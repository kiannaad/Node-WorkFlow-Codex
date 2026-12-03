import { execFileSync } from 'node:child_process';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const output = process.platform === 'win32'
  ? execFileSync('cmd.exe', ['/d', '/s', '/c', 'npm ls --omit=dev --all --parseable'], { encoding: 'utf8', windowsHide: true })
  : execFileSync(npm, ['ls', '--omit=dev', '--all', '--parseable'], { encoding: 'utf8' });
const entries = new Map();
for (const path of output.trim().split(/\r?\n/).slice(1)) {
  const pkg = JSON.parse(await readFile(join(path, 'package.json'), 'utf8'));
  const files = (await readdir(path)).filter(name => /^(?:licen[sc]e|notice|copying)(?:\..*)?$/i.test(name));
  const texts = await Promise.all(files.map(async name => {
    try { return `### ${name}\n\n\`\`\`text\n${(await readFile(join(path, name), 'utf8')).replaceAll('```', "'''")}\n\`\`\``; }
    catch { return ''; }
  }));
  const license = typeof pkg.license === 'string' ? pkg.license : JSON.stringify(pkg.license || pkg.licenses || 'See upstream');
  entries.set(`${pkg.name}@${pkg.version}`, `## ${pkg.name}@${pkg.version}\n\nLicense: ${license}\n\n${texts.filter(Boolean).join('\n\n')}`);
}
const text = '# Third-party notices\n\nGenerated from the installed production dependency tree. These dependencies retain their own licenses. Inclusion does not imply every package is present in every bundle.\n\n' + [...entries].sort(([a], [b]) => a.localeCompare(b)).map(([, text]) => text).join('\n\n') + '\n';
await writeFile(resolve('THIRD_PARTY_NOTICES.md'), text);
console.log(`Recorded ${entries.size} production package notices`);
