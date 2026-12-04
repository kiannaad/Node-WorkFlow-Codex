import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadModule} from './load-module.mjs';
const {AppServerClient}=await loadModule('server/src/app-server-client.ts');
const {project}=await loadModule('server/src/graph-projector.ts');
function fixture(){
 const app=new AppServerClient(),calls=[],threads=new Map([['root',[{id:'t1',status:'completed'}]]]);let next=1;
 app.start=async()=>{};app.readThread=async()=>({thread:{cwd:'C:/Example'}});app.composerOptions=async()=>[{id:'skill:study',kind:'skill',name:'study',path:'C:/study/SKILL.md'}];
 app.listTurns=async id=>({data:structuredClone(threads.get(id)),nextCursor:null});
 app.request=async(method,params)=>{calls.push({method,params});if(method==='thread/resume')return {thread:{id:params.threadId}};if(method==='thread/turns/list')return {data:structuredClone(threads.get(params.threadId).slice(-1))};if(method==='thread/fork'){const id='branch'+next++;const source=threads.get(params.threadId);const anchor=source.findIndex(t=>t.id===params.lastTurnId);threads.set(id,structuredClone(source.slice(0,anchor+1)));return {thread:{id}};}if(method==='turn/start'){const turn={id:'t'+(++next),status:'completed'};threads.get(params.threadId).push(turn);return {turn};}throw Error('Unexpected '+method);};
 return {app,calls,threads};
}
test('twenty tail replies across four leaf paths create no redundant sessions, and shared history stays in the graph',async()=>{
 const {app,calls,threads}=fixture();await app.sendFromNode('root','t1','continue');
 for(let i=0;i<3;i++)await app.sendFromNode('root','t1','different direction');
 assert.equal(threads.size,4);const originalPrefix=structuredClone(threads.get('root').slice(0,1));
 for(const id of [...threads.keys()])for(let i=0;i<5;i++){const result=await app.sendFromNode(id,threads.get(id).at(-1).id,'continue');assert.equal(result.action,'continued');assert.equal(result.threadId,id);}
 assert.equal(threads.size,4);assert.equal(calls.filter(c=>c.method==='thread/fork').length,3);assert.deepEqual(threads.get('root').slice(0,1),originalPrefix);
 const snapshots=[...threads].map(([id,turns])=>({id,turns,forkedFromId:id==='root'?null:'root'}));const graph=project({cwd:'C:/Example',threadIds:[...threads.keys()],nodePositions:{},nodeOverrides:{t1:{title:'My learning note'}}},snapshots);assert.equal(graph.nodes.find(n=>n.id==='t1').data.title,'My learning note');const parents=new Set(graph.edges.map(e=>e.source));assert.equal(graph.nodes.filter(n=>!parents.has(n.id)).length,4);await app.close();
});
test('historical fork and forced latest fork leave original history unchanged',async()=>{
 const {app,threads}=fixture();await app.sendFromNode('root','t1','continue');const saved=structuredClone(threads.get('root'));
 assert.equal((await app.sendFromNode('root','t1','history')).action,'forked');assert.deepEqual(threads.get('root'),saved);
 assert.equal((await app.sendFromNode('root',saved.at(-1).id,'explicit',undefined,[],true)).action,'forked');assert.deepEqual(threads.get('root'),saved);await app.close();
});
test('continuation retains skill/image inputs and rejects missing or active anchors without forking',async()=>{
 const {app,calls,threads}=fixture();await app.sendFromNode('root','t1','/Study','model',[{path:'C:/image.png',image:true}]);const sent=calls.find(c=>c.method==='turn/start');assert.deepEqual(sent.params.input.map(i=>i.type),['text','localImage','skill']);assert.equal(sent.params.model,'model');calls.length=0;
 await assert.rejects(app.sendFromNode('root','missing','no'),/不存在/);threads.get('root').at(-1).status='inProgress';await assert.rejects(app.sendFromNode('root',threads.get('root').at(-1).id,'no'),/尚未结束/);assert.equal(calls.length,0);await app.close();
});
test('rechecks latest turn after resume and surfaces lock errors without creating fallback branches',async()=>{
 const {app,calls}=fixture();const original=app.request;app.request=async(method,params)=>method==='thread/turns/list'?{data:[{id:'external-update',status:'completed'}]}:original(method,params);
 await assert.rejects(app.sendFromNode('root','t1','continue'),/已更新/);assert(!calls.some(c=>['thread/fork','turn/start'].includes(c.method)));
 app.request=async()=>{throw Error('thread locked by another application')};await assert.rejects(app.sendFromNode('root','t1','continue'),/locked/);await app.close();
});
test('scans all turn pages and rejects simultaneous submissions on the same session',async()=>{
 const {app,threads}=fixture();threads.get('root').push({id:'last',status:'completed'});let release;app.listTurns=async(_id,cursor)=>cursor?{data:[{id:'last',status:'completed'}],nextCursor:null}:await new Promise(resolve=>{release=()=>resolve({data:[{id:'t1',status:'completed'}],nextCursor:'next'});});
 const first=app.sendFromNode('root','last','continue');await Promise.resolve();await assert.rejects(app.sendFromNode('root','last','duplicate'),/重复发送/);release();assert.equal((await first).action,'continued');await app.close();
});

test('authenticated node-message endpoint selects the action and preserves the original thread ID on continuation',async()=>{
 const {EventEmitter}=await import('node:events');const {WorkbenchServer}=await loadModule('server/src/http-server.ts');const app=new EventEmitter();app.readThread=async id=>({thread:{id,cwd:'C:/Example'}});const calls=[];app.sendFromNode=async(...args)=>{calls.push(args);return {threadId:args[5]?'branch':'root',turnId:'new',action:args[5]?'forked':'continued'};};const workbench=new WorkbenchServer(app,new EventEmitter(),'.');workbench.cwd='C:/Example';await workbench.listen();try{
 const continued=await workbench.desktopRequest('/api/threads/root/messages','POST',JSON.stringify({turnId:'last',prompt:'continue',forceFork:false}));assert.equal(continued.threadId,'root');assert.equal(continued.action,'continued');
 const forked=await workbench.desktopRequest('/api/threads/root/messages','POST',JSON.stringify({turnId:'last',prompt:'branch',forceFork:true}));assert.equal(forked.action,'forked');assert.deepEqual(calls.map(c=>c[5]),[false,true]);
 await assert.rejects(workbench.desktopRequest('/api/threads/root/messages','POST',JSON.stringify({turnId:'last',prompt:'bad',forceFork:'true'})),/valid branch mode/);
 }finally{await workbench.close();}
});
