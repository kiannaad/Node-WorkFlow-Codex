import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {build} from 'esbuild';
import {EventEmitter} from 'node:events';
import {loadModule} from './load-module.mjs';
const {AppServerClient}=await loadModule('server/src/app-server-client.ts');
const {WorkbenchServer}=await loadModule('server/src/http-server.ts');
const bridgeCode=(await build({entryPoints:['web/src/desktop-bridge.ts'],bundle:true,format:'iife',globalName:'bridge',write:false,logLevel:'silent'})).outputFiles[0].text;
function bridgeFixture(){
 const listeners=new Map(), messages=[],timers=new Set();
 const parent={postMessage(message){messages.push(message);}};
 const window={parent,addEventListener(name,callback){listeners.set(name,callback);}};
 const context=vm.createContext({window,DOMException,setTimeout(callback,ms){const t=setTimeout(callback,ms);timers.add(t);return t;},clearTimeout(t){timers.delete(t);clearTimeout(t);}});
 vm.runInContext(bridgeCode,context);
 const reply=(request,result)=>listeners.get('message')({source:parent,data:{jsonrpc:'2.0',id:request.id,result}});
 return {bridge:context.bridge,messages,timers,reply,teardown:()=>listeners.get('message')({source:parent,data:{jsonrpc:'2.0',id:999,method:'ui/resource-teardown'}}),hide:()=>listeners.get('pagehide')(),show:()=>listeners.get('pageshow')()};
}
test('pagehide cancels initialization and blocks new host calls, pageshow can initialize again',async()=>{
 const f=bridgeFixture();const first=f.bridge.desktopApi('/api/revision',{});const rejected=assert.rejects(first,{name:'AbortError'});f.hide();await rejected;assert.equal(f.timers.size,0);
 await assert.rejects(f.bridge.desktopApi('/api/revision',{}),{name:'AbortError'});assert.equal(f.messages.length,1);
 f.show();const reopened=f.bridge.desktopApi('/api/revision',{});f.reply(f.messages.at(-1),{});await Promise.resolve();await Promise.resolve();f.reply(f.messages.at(-1),{structuredContent:{value:42}});assert.equal(await reopened,42);assert.equal(f.timers.size,0);
});
test('abort cancels a pending tool response immediately and ignores late replies',async()=>{
 const f=bridgeFixture();const controller=new AbortController();const result=f.bridge.desktopApi('/api/revision',{signal:controller.signal});
 f.reply(f.messages[0],{});await new Promise(setImmediate);const tool=f.messages.at(-1);assert.equal(tool.method,'tools/call');const rejection=assert.rejects(result,{name:'AbortError'});controller.abort();await rejection;f.reply(tool,{structuredContent:{value:42}});assert.equal(f.timers.size,0);
});
test('App Server close rejects pending requests before process exit and is idempotent',async()=>{
 const app=new AppServerClient(),child=new EventEmitter();let eof=0;
 Object.assign(child,{exitCode:null,signalCode:null,stdin:{write(){},end(){eof++;queueMicrotask(()=>child.emit('exit',0));}}});app.child=child;
 const pending=app.request('example',{});const rejection=assert.rejects(pending,/closing/);const first=app.close();assert.equal(first,app.close());await first;await rejection;assert.equal(eof,1);await assert.rejects(app.start(),/closing/);assert.equal(app.pending.size,0);
});
test('workbench close aborts local fetches and closes its HTTP listener',async()=>{
 const app=new EventEmitter(),approvals=new EventEmitter();const workbench=new WorkbenchServer(app,approvals,'.');await workbench.listen();const port=workbench.port;assert.equal((await fetch(`http://127.0.0.1:${port}/health`)).status,200);workbench.close();workbench.close();await assert.rejects(workbench.desktopRequest('/api/revision','GET'),/closing/);await assert.rejects(fetch(`http://127.0.0.1:${port}/health`));assert.equal(workbench.lifetime.signal.aborted,true);
});

test('abort during shared initialization rejects only that caller without sending its tool call',async()=>{
 const f=bridgeFixture(),controller=new AbortController();const cancelled=f.bridge.desktopApi('/api/revision',{signal:controller.signal});const rejected=assert.rejects(cancelled,{name:'AbortError'});controller.abort();await rejected;
 const second=f.bridge.desktopApi('/api/revision',{});f.reply(f.messages[0],{});await Promise.resolve();await Promise.resolve();await Promise.resolve();assert.equal(f.messages.filter(m=>m.method==='tools/call').length,1);f.reply(f.messages.at(-1),{structuredContent:{value:42}});assert.equal(await second,42);assert.equal(f.timers.size,0);
});

test('host resource teardown acknowledges and releases pending bridge calls',async()=>{
 const f=bridgeFixture();const pending=f.bridge.desktopApi('/api/revision',{});const rejected=assert.rejects(pending,{name:'AbortError'});f.teardown();await rejected;assert.equal(f.messages.at(-1).id,999);assert.equal(f.timers.size,0);await assert.rejects(f.bridge.desktopApi('/api/revision',{}),{name:'AbortError'});
});
test('workbench shutdown drains already accepted writes before completing',async()=>{
 const app=new EventEmitter(),workbench=new WorkbenchServer(app,new EventEmitter(),'.');let finish;const write=new Promise(resolve=>{finish=resolve;});workbench.writes.add(write);let closed=false;const close=workbench.close().then(()=>{closed=true;});await new Promise(setImmediate);assert.equal(closed,false);finish();await close;assert.equal(closed,true);
});
