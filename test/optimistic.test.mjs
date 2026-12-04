import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadModule} from './load-module.mjs';
const {CreationOperations}=await loadModule('server/src/creation-operations.ts');
const {creationRequestId,pendingPosition,withPendingCreations}=await loadModule('web/src/pending-creations.ts');
test('creation operations deduplicate in-flight requests and retain completed/failed results without replay',async()=>{
 const store=new CreationOperations();let finish,calls=0;const work=()=>{calls++;return new Promise(resolve=>finish=resolve)};const id='1234567890abcdef';const first=store.run(id,'C:/Example','same',work);const second=store.run(id,'C:/Example','same',work);assert.equal(first,second);await Promise.resolve();assert.equal(calls,1);assert.equal(store.lookup(id).status,'pending');finish({threadId:'t',turnId:'r'});await first;assert.equal(store.lookup(id).status,'completed');assert.equal((await store.run(id,'C:/Example','same',()=>{throw Error('replayed')})).threadId,'t');await assert.rejects(store.run(id,'C:/Other','same',work),/does not match/);
 const failed='failed1234567890';await assert.rejects(store.run(failed,'C:/Example','x',async()=>{throw Error('failed after dispatch')}),/failed after/);assert.equal(store.lookup(failed).status,'failed');await assert.rejects(store.run(failed,'C:/Example','x',async()=>({threadId:'new',turnId:'new'})),/failed after/);assert.equal(store.lookup('missing'),undefined);
});
test('pending graph is local, workspace scoped, avoids collisions and never mutates real nodes or notes',()=>{
 const node={id:'anchor',type:'turn',position:{x:0,y:0},data:{title:'Study',threadId:'t',summary:'note'}};const graph={nodes:[node],edges:[],includedAncestorThreadIds:[],uncertain:[]};const before=JSON.stringify(graph);const task={id:'1234567890abcdef',cwd:'C:/Example',prompt:'continue',target:node,files:[],forceFork:false,stage:'queued',position:pendingPosition(graph,node)};const next=withPendingCreations(graph,[task],'C:/Example');assert.equal(next.nodes.length,2);assert.equal(next.edges[0].target,'pending:'+task.id);assert.equal(next.nodes[1].data.threadId,'');assert.equal(next.nodes[1].data.pending,true);assert.equal(JSON.stringify(graph),before);assert.equal(withPendingCreations(graph,[task],'C:/Other'),graph);assert.equal(withPendingCreations(graph,[],'C:/Example'),graph);assert.notDeepEqual(pendingPosition(next,node),task.position);
});

test('HTTP creation IDs deduplicate native calls and retain captured workspace while a switch occurs',async()=>{
 const {EventEmitter}=await import('node:events');const {WorkbenchServer}=await loadModule('server/src/http-server.ts');const app=new EventEmitter();let calls=0,release;app.startRoot=async(cwd)=>{calls++;assert.equal(cwd,'C:/Example');return await new Promise(resolve=>{release=()=>resolve({threadId:'created',turnId:'turn'});});};const server=new WorkbenchServer(app,new EventEmitter(),'.');server.cwd='C:/Example';await server.listen();
 try{
 const body=JSON.stringify({requestId:'request1234567890',cwd:'C:/Example',prompt:'Study'});const one=server.desktopRequest('/api/threads','POST',body),two=server.desktopRequest('/api/threads','POST',body);
 for(let i=0;i<50&&!release;i++)await new Promise(resolve=>setTimeout(resolve,5));assert.equal(calls,1);assert.equal((await server.desktopRequest('/api/operations/request1234567890','GET')).status,'pending');server.cwd='C:/Other';release();assert.deepEqual(await one,await two);assert.equal((await server.desktopRequest('/api/operations/request1234567890','GET')).cwd,'C:/Example');
 await assert.rejects(server.desktopRequest('/api/threads','POST',body),/工作区已切换/);await assert.rejects(server.desktopRequest('/api/canvas/selection','PUT',JSON.stringify({cwd:'C:/Example',threadIds:['created']})),/工作区已切换/);assert.equal(calls,1);
 }finally{await server.close();}
});
test('operation capacity evicts completed records without replaying retired IDs or blocking new creations',async()=>{
 const store=new CreationOperations();for(let i=0;i<257;i++)await store.run('request-'+String(i).padStart(16,'0'),'C:/Example','same',async()=>({threadId:'t',turnId:'r'}));assert.equal(store.lookup('request-'+String(0).padStart(16,'0')),undefined);await assert.rejects(store.run('request-'+String(0).padStart(16,'0'),'C:/Example','same',async()=>{throw Error('replayed')}),/已过期/);
});

test('creation IDs use cryptographic entropy without requiring randomUUID in an opaque host',()=>{
 const first=creationRequestId(),second=creationRequestId();assert.match(first,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);assert.notEqual(first,second);
});
