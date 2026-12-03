import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const transport = new StdioClientTransport({ command: process.execPath, args: ['dist/server/index.mjs'], cwd: resolve('release/codex-node-workflow'), stderr: 'pipe' });
const client = new Client({ name: 'package-check', version: '1' });
try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  const tool = tools.find(tool => tool.name === 'node_workflow_desktop');
  assert(tool);
  const uri = `ui://node-workflow/desktop-v${pkg.version}.html`;
  assert.equal(tool._meta.ui.resourceUri, uri);
  const first = await client.readResource({ uri });
  const html = first.contents[0].text;
  const second = await client.readResource({ uri });
  assert.equal(second.contents[0].text, html);
  for (const text of ['少女祈祷中', 'data:image/png;base64,', 'skeleton-cover', '正在启动界面', 'diagram-dialog']) assert(html.includes(text), `missing ${text}`);
  assert(!html.includes('__PRAYER_SPRITE__'));
  assert(!/<script[^>]+src=/.test(html));
  assert(!/import\s*\(\s*["']\.?\//.test(html));
  await mkdir('test-results', { recursive: true });
  await writeFile('test-results/desktop.html', html);
  console.log(JSON.stringify({ version: pkg.version, resourceBytes: Buffer.byteLength(html), selfContained: true, repeatReadMatches: true }));
} finally { await client.close(); }
