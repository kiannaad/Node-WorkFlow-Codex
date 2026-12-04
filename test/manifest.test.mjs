import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, isAbsolute } from 'node:path';

test('plugin manifest uses a portable relative working directory and entrypoint', async () => {
  const manifest = JSON.parse(await readFile('.mcp.json', 'utf8'));
  const server = manifest.mcpServers['node-workflow'];
  assert.equal(server.cwd, '.', 'Desktop does not expand PLUGIN_ROOT in cwd');
  assert(!server.args.some(arg => arg.includes('${')));
  const root = resolve('.');
  assert(isAbsolute(resolve(root, server.cwd, server.args[0])));
});
