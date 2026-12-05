import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadModule} from './load-module.mjs';
const {composerCatalog,composerReferences}=await loadModule('server/src/composer-catalog.ts');
const {AppServerClient}=await loadModule('server/src/app-server-client.ts');
const entries=[{id:'skill:study',name:'study',kind:'skill',path:'C:/skills/study/SKILL.md'},{id:'plugin:study',name:'study',kind:'mention',path:'plugin://study@example'}];
test('references are case insensitive, deduplicated and use native input types with deterministic slash/at resolution',()=>{
 assert.deepEqual(composerReferences('/Study test @study @study /missing email@study https://study',entries),[{type:'skill',name:'study',path:entries[0].path},{type:'mention',name:'study',path:entries[1].path}]);
});
test('catalog excludes disabled/uninstalled entries and keeps first native skill precedence',async()=>{
 const source={request:async method=>method==='skills/list'?{data:[{skills:[{name:'study',path:'first',enabled:true,description:'first'},{name:'study',path:'second',enabled:true},{name:'off',enabled:false}]}]}:{marketplaces:[{plugins:[{id:'on@example',name:'on',installed:true,enabled:true},{id:'off',name:'off',installed:true,enabled:false},{id:'absent',name:'absent',installed:false,enabled:true}]}]}};
 const catalog=await composerCatalog(source,'C:/Example');assert.equal(catalog.length,2);assert.equal(catalog[0].path,'first');assert.equal(catalog[1].path,'plugin://on@example');
});
test('root and fork turns include structural references without losing images; discovery failure cannot create a thread',async()=>{
 const app=new AppServerClient();const calls=[];app.start=async()=>{};app.composerOptions=async()=>entries;app.readThread=async()=>({thread:{cwd:'C:/Example'}});app.request=async(method,params)=>{calls.push({method,params});return method==='turn/start'?{turn:{id:'turn'}}:{thread:{id:'thread'}};};
 await app.startRoot('C:/Example','/Study @study','model',[{path:'C:/image.png',image:true}]);const input=calls.find(c=>c.method==='turn/start').params.input;assert.deepEqual(input.map(i=>i.type),['text','localImage','skill','mention']);calls.length=0;
 await app.forkAt('parent','turn','/Study');assert.equal(calls.find(c=>c.method==='turn/start').params.input[1].type,'skill');calls.length=0;
 app.composerOptions=async()=>{throw Error('catalog offline')};await assert.rejects(app.startRoot('C:/Example','/study'),/catalog offline/);assert.equal(calls.length,0);
 await app.startRoot('C:/Example','plain message');assert.equal(calls[0].method,'thread/start');await app.close();
});

test('precise mode asks for JSON title and answer without changing ordinary mode',async()=>{
 const app=new AppServerClient(),calls=[];app.start=async()=>{};app.request=async(method,params)=>{calls.push({method,params});return method==='turn/start'?{turn:{id:'turn'}}:{thread:{id:'thread'}};};
 await app.startRoot('C:/Example','普通提问',undefined,[],true);
 const precise=calls.find(c=>c.method==='turn/start').params.input[0].text;
 assert.match(precise,/title 和 answer/);assert.match(precise,/普通提问/);
 calls.length=0;await app.startRoot('C:/Example','普通提问');assert.equal(calls.find(c=>c.method==='turn/start').params.input[0].text,'普通提问');await app.close();
});
