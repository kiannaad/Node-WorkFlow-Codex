import { cp, mkdir, rm, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const target = join(root, 'release', 'codex-node-workflow');
if (resolve(target) !== resolve(root, 'release/codex-node-workflow')) throw Error('Unexpected release path');
await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });
for (const name of ['.codex-plugin', '.mcp.json', 'skills', 'dist', 'docs', 'README.md', 'README.zh-CN.md', 'README.en.md', 'SECURITY.md', 'CHANGELOG.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) {
  await cp(join(root, name), join(target, name), { recursive: true });
}
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const manifest = JSON.parse(await readFile(join(target, '.codex-plugin/plugin.json'), 'utf8'));
if (pkg.version !== manifest.version) throw Error('Package and plugin versions differ');
const marketplacePath = join(root, '.agents/plugins/marketplace.json');
const marketplace = JSON.parse(await readFile(marketplacePath, 'utf8'));
marketplace.plugins[0].version = pkg.version;
await writeFile(marketplacePath, JSON.stringify(marketplace, null, 2) + '\n');
console.log(`Packaged ${pkg.name} ${pkg.version} in release/codex-node-workflow`);
