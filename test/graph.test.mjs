import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadModule } from './load-module.mjs';
const { project } = await loadModule('server/src/graph-projector.ts');
const { workspaceOptions, initialWorkspace, rememberWorkspace } = await loadModule('server/src/runtime-config.ts');

test('shared turns yield one real branch with stable nonoverlapping layout', () => {
  const turns = [{ id: 't1', status: 'completed' }, { id: 't2', status: 'completed' }];
  const threads = [{ id: 'root', turns }, { id: 'branch', forkedFromId: 'root', turns: [turns[0], { id: 't3', status: 'completed' }] }];
  const state = { cwd: 'C:\\Example', threadIds: ['root', 'branch'], nodePositions: {}, nodeOverrides: {} };
  const graph = project(state, threads);
  assert.equal(graph.nodes.length, 3);
  assert.ok(graph.edges.some(edge => edge.source === 't1' && edge.target === 't3'));
  assert.equal(new Set(graph.nodes.map(node => JSON.stringify(node.position))).size, 3);
  assert.deepEqual(project(state, threads), graph);
  state.nodePositions.t1 = { x: 800, y: 400 };
  assert.deepEqual(project(state, threads).nodes.find(node => node.id === 't1').position, state.nodePositions.t1);
});

test('workspace discovery respects CODEX_HOME and saved roots without personal defaults', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'node-workflow-test-'));
  const previousHome = process.env.CODEX_HOME, previousWorkspace = process.env.NODE_WORKFLOW_WORKSPACE;
  process.env.CODEX_HOME = dir; delete process.env.NODE_WORKFLOW_WORKSPACE;
  try {
    const active = join(dir, 'active'), project = join(dir, 'project'), saved = join(dir, 'saved');
    await mkdir(active); await mkdir(project); await mkdir(saved);
    await writeFile(join(dir, '.codex-global-state.json'), JSON.stringify({
      'local-projects': { example: { name: 'Example', rootPaths: [project] } },
      'electron-owner-value:active-workspace-roots:example': [active],
      'electron-owner-value:electron-saved-workspace-roots:example': [saved, active],
    }));
    const options = await workspaceOptions();
    assert.deepEqual(options.map(option => option.cwd), [project]);
    assert.equal(options.find(option => option.cwd === project).name, 'Example');
  } finally {
    if (previousHome === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = previousHome;
    if (previousWorkspace === undefined) delete process.env.NODE_WORKFLOW_WORKSPACE; else process.env.NODE_WORKFLOW_WORKSPACE = previousWorkspace;
    await rm(dir, { recursive: true, force: true });
  }
});

test('workspace discovery uses migrated native projects rather than stale legacy project entries', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'node-workflow-project-test-'));
  const oldHome = process.env.CODEX_HOME, oldWorkspace = process.env.NODE_WORKFLOW_WORKSPACE;
  process.env.CODEX_HOME = dir; delete process.env.NODE_WORKFLOW_WORKSPACE;
  try {
    const native = join(dir, 'native'), legacy = join(dir, 'deleted-legacy'), active = join(dir, 'active');
    await writeFile(join(dir, '.codex-global-state.json'), JSON.stringify({
      'local-projects': { old: { name: 'Outdated', rootPaths: [legacy] } },
      'electron-owner-value:active-workspace-roots:example': [active],
    }));
    await mkdir(native); await mkdir(active); await mkdir(legacy);
    const options = await workspaceOptions({ projects: async () => [{ id: 'native', name: 'Native project', roots: [{ path: native }, { path: active }] }] });
    assert.ok(options.some(option => option.cwd === native && option.name === 'Native project'));
    assert.ok(!options.some(option => option.cwd === legacy), 'deleted legacy projects must not be resurrected');
    assert.equal(options.filter(option => option.cwd === active).length, 1);
    assert.equal(options.find(option => option.cwd === active).name, 'Native project');
    const source = { projects: async () => [{ id: 'one', name: 'First', roots: [{ path: native }] }, { id: 'two', name: 'Second', roots: [{ path: active }, { path: join(dir, 'missing') }] }] };
    assert.deepEqual((await workspaceOptions(source)).map(option => option.cwd), [native, active]);
    assert.equal(await initialWorkspace(source), native);
    await rememberWorkspace(active);
    assert.equal(await initialWorkspace(source), active);
    assert.equal(await initialWorkspace({ projects: async () => [{ id: 'one', name: 'First', roots: [{ path: native }] }] }), native);

    const empty = await workspaceOptions({ projects: async () => [] });
    assert.ok(!empty.some(option => option.cwd === legacy), 'a supported empty native list must remain authoritative');
    const fallback = await workspaceOptions({ projects: async () => { throw Object.assign(new Error('unsupported'), { code: -32601 }); } });
    assert.ok(fallback.some(option => option.cwd === legacy));
    await assert.rejects(workspaceOptions({ projects: async () => { throw new Error('project service offline'); } }), /project service offline/);
  } finally {
    if (oldHome === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = oldHome;
    if (oldWorkspace === undefined) delete process.env.NODE_WORKFLOW_WORKSPACE; else process.env.NODE_WORKFLOW_WORKSPACE = oldWorkspace;
    await rm(dir, { recursive: true, force: true });
  }
});

test('JSON title is exposed separately while the original question stays available', () => {
  const state={cwd:'C:/Example',threadIds:['root'],nodePositions:{},nodeOverrides:{}};
  const prompt='帮我解释这段代码';
  const instruction='\n\n[Node Workflow 精确标题]\n请仅输出有效 JSON 对象';
  const turn={id:'turn',status:'completed',items:[{type:'userMessage',content:[{type:'text',text:prompt+instruction}]},{type:'agentMessage',text:JSON.stringify({title:'解释注册流程',answer:'完整回答'})}]};
  const data=project(state,[{id:'root',turns:[turn]}]).nodes[0].data;
  assert.equal(data.title,'解释注册流程');assert.equal(data.originalPrompt,prompt);
  state.nodeOverrides.turn={title:'手动标题'};
  assert.equal(project(state,[{id:'root',turns:[turn]}]).nodes[0].data.title,'手动标题');
  const ordinary={...turn,items:[{type:'userMessage',content:[{type:'text',text:prompt}]},turn.items[1]]};
  assert.equal(project({...state,nodeOverrides:{}},[{id:'root',turns:[ordinary]}]).nodes[0].data.title,prompt);
});
