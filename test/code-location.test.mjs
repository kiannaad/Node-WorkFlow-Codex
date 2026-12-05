import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadModule} from './load-module.mjs';
const {parseLocalFileLocation}=await loadModule('server/src/code-location.ts');
test('local code links retain line and column for editor navigation',()=>{
 assert.deepEqual(parseLocalFileLocation('C:/work/main.ts:42:7'),{path:'C:/work/main.ts',line:42,column:7});
 assert.deepEqual(parseLocalFileLocation('file:///C:/work/main.ts#L28C3'),{path:'C:\\work\\main.ts',line:28,column:3});
 assert.deepEqual(parseLocalFileLocation('C:/work/main.ts'),{path:'C:/work/main.ts',line:undefined,column:undefined});
 assert.throws(()=>parseLocalFileLocation('C:/work/main.ts:0'),/行号/);
});
