import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { loadModule } from './load-module.mjs';
const { ReadCache } = await loadModule('server/src/services/read-cache.ts');
const { ThreadIndex } = await loadModule('server/src/services/thread-index.ts');
const { AppServerClient } = await loadModule('server/src/app-server-client.ts');
const { readPreference, savePreference } = await loadModule('web/src/preferences.ts');

test('model preferences tolerate a sandbox without browser storage', () => {
  savePreference('example', 'model-one');
  assert.equal(readPreference('example'), 'model-one');
  assert.equal(readPreference('unknown'), '');
});

test('read cache coalesces pending reads, expires, and recovers after errors', async () => {
  let now = Date.now(), calls = 0;
  const original = Date.now; Date.now = () => now;
  try {
    const cache = new ReadCache(2);
    const load = async () => ++calls;
    assert.deepEqual(await Promise.all([cache.get('a', 10, load), cache.get('a', 10, load)]), [1, 1]);
    now += 11; assert.equal(await cache.get('a', 10, load), 2);
    await assert.rejects(cache.get('bad', 10, async () => { throw Error('expected'); }));
    assert.equal(await cache.get('bad', 10, async () => 42), 42);
    cache.deleteWhere(key => key === 'a'); assert.equal(await cache.get('a', 10, load), 3);
  } finally { Date.now = original; }
});

function fixture() {
  const app = new EventEmitter();
  const counts = { reads: 0, turns: 0, archived: 0, active: 0, items: 0 };
  const external = { archived: false, version: 1 };
  app.listThreads = async ({ archived }) => {
    counts[archived ? 'archived' : 'active']++;
    return { data: archived ? (external.archived ? [{ id: 'a' }] : []) : [{ id: 'a', updatedAt: external.version, cwd: 'C:\\Example', status: { type: 'idle' } }], nextCursor: null };
  };
  app.readThread = async id => { counts.reads++; return { thread: { id, cwd: 'C:\\Example' } }; };
  app.listTurns = async id => { counts.turns++; return { data: [{ id: 'turn-' + id, status: 'completed' }], nextCursor: null }; };
  app.listItems = async () => { counts.items++; return { data: [{ turnId: 'turn-a', item: { id: 'answer', type: 'agentMessage', phase: 'final_answer', text: 'Example answer' } }], nextCursor: null }; };
  const state = { cwd: 'C:\\Example', threadIds: ['a'], nodePositions: {}, nodeOverrides: {} };
  const index = new ThreadIndex(app, { load: async () => state, save: async () => {} });
  return { app, counts, external, state, index };
}

test('workspace indexes and completed snapshots survive repeated requests; external changes remain visible', async () => {
  let now = Date.now(); const original = Date.now; Date.now = () => now;
  try {
    const { app, counts, external, state, index } = fixture();
    const first = await index.canvas(state.cwd); now += 6000;
    const second = await index.canvas(state.cwd);
    assert.equal(counts.archived, 1); assert.equal(counts.reads, 1);
    assert.equal(first.graph, second.graph, 'unchanged projection reused');
    app.emit('notification', 'item/agentMessage/delta', { threadId: 'a' });
    await index.canvas(state.cwd); assert.equal(counts.reads, 1);
    app.emit('notification', 'turn/completed', { threadId: 'a' });
    await index.canvas(state.cwd); assert.equal(counts.reads, 2);
    now += 16000; external.version++; await index.canvas(state.cwd); assert.equal(counts.reads, 3);
    now += 16000; external.archived = true;
    assert.equal((await index.canvas(state.cwd)).graph.nodes.length, 0);
  } finally { Date.now = original; }
});

test('list revision avoids resending/regrouping unchanged rows', async () => {
  const { index, state } = fixture();
  const initial = await index.list(state.cwd);
  const unchanged = await index.list(state.cwd, false, undefined, initial.revision);
  assert.equal(unchanged.unchanged, true); assert.deepEqual(unchanged.data, []);
  await assert.rejects(index.list(state.cwd, false, '-1'));
});

test('final answers share concurrent reads and invalidate on completion', async () => {
  const { app, counts, index } = fixture();
  const [a, b] = await Promise.all([index.answer('a', 'turn-a'), index.answer('a', 'turn-a')]);
  assert.equal(a, b); assert.equal(counts.items, 1); assert.equal(a.data[0].item.text, 'Example answer');
  app.emit('notification', 'turn/completed', { threadId: 'a' });
  await index.answer('a', 'turn-a'); assert.equal(counts.items, 2);
});

test('answer hydration keeps full deferred final text and drops tool/reasoning entries', async () => {
  const { app, index } = fixture();
  app.listItems = async (_thread, _turn, cursor) => cursor ? { data: [{ turnId: 'turn-a', outputDeferred: true, item: { id: 'final', type: 'agentMessage', phase: 'final_answer' } }], nextCursor: null } : { data: [{ turnId: 'turn-a', item: { type: 'reasoning' } }], nextCursor: 'next' };
  app.request = async method => {
    assert.equal(method, 'thread/items/read');
    return { data: [{ turnId: 'turn-a', item: { id: 'final', type: 'agentMessage', phase: 'final_answer', text: 'Full hydrated answer' } }] };
  };
  const result = await index.answer('a', 'turn-a');
  assert.equal(result.data.length, 1); assert.equal(result.data[0].item.text, 'Full hydrated answer');
});

test('model catalogs are cached separately per provider without starting real Codex', async () => {
  const app = new AppServerClient(); let reads = 0;
  app.start = async () => {};
  app.request = async () => { reads++; return { data: [{ model: 'example', displayName: 'Example' }], nextCursor: null }; };
  await Promise.all([app.models('one'), app.models('one')]); assert.equal(reads, 1);
  await app.models('two'); assert.equal(reads, 2);
  app.close();
});

test('invalidated pending reads cannot overwrite a newer cache entry', async () => {
  const cache = new ReadCache(2);
  let finish;
  const old = cache.get('key', 10000, () => new Promise(resolve => { finish = resolve; }));
  await Promise.resolve();
  cache.deleteWhere(key => key === 'key');
  assert.equal(await cache.get('key', 10000, async () => 'new'), 'new');
  finish('old'); await old;
  assert.equal(await cache.get('key', 10000, async () => 'unexpected'), 'new');
});

test('thread header reads coalesce and lifecycle notifications invalidate them', async () => {
  const app = new AppServerClient(); let reads = 0;
  app.start = async () => {};
  app.request = async () => { reads++; return { thread: { id: 'example', cwd: 'C:\\Example' } }; };
  await Promise.all([app.readThread('example'), app.readThread('example')]);
  assert.equal(reads, 1);
  app.handleLine(JSON.stringify({ method: 'turn/completed', params: { threadId: 'example' } }));
  await app.readThread('example'); assert.equal(reads, 2);
  app.close();
});

test('native project discovery consumes every page and all project roots', async () => {
  const app = new AppServerClient(); const cursors = [];
  app.start = async () => {};
  app.request = async (method, params) => {
    assert.equal(method, 'project/list'); cursors.push(params.cursor);
    return params.cursor ? { data: [{ id: 'b', name: 'Second', roots: [{ path: 'C:\\Two' }, { path: 'C:\\Three' }] }], nextCursor: null }
      : { data: [{ id: 'a', name: 'First', roots: [{ path: 'C:\\One' }] }], nextCursor: 'page-2' };
  };
  const projects = await app.projects();
  assert.deepEqual(cursors, [undefined, 'page-2']);
  assert.equal(projects.flatMap(project => project.roots).length, 3);
  app.close();
});
