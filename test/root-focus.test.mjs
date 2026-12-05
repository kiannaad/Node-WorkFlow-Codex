import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadModule} from './load-module.mjs';
const {rootFocusNode}=await loadModule('web/src/graph/root-focus.ts');
const node=(id,threadId,turnIndex,x,y)=>({id,position:{x,y},data:{threadId,turnIndex}});
test('root locator chooses head or deepest lower leaf, independently of other trees',()=>{
 const nodes=[node('root','root',0,0,0),node('a','root',1,300,100),node('b','branch',2,600,100),node('c','branch2',2,600,350),node('d','branch3',3,900,200),node('other','other',0,0,900)];
 const edges=[['root','a'],['a','b'],['a','c'],['b','d']].map(([source,target])=>({source,target}));
 const graph={nodes,edges};
 assert.equal(rootFocusNode(graph,'root','head').id,'root');
 assert.equal(rootFocusNode(graph,'root','tail').id,'d');
 assert.equal(rootFocusNode(graph,'other','tail').id,'other');
 edges.pop();
 assert.equal(rootFocusNode(graph,'root','tail').id,'c');
});
