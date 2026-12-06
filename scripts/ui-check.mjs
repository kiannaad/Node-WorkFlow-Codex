import { spawn, spawnSync } from 'node:child_process';
const python = process.env.PYTHON || 'python';
const server = spawn(python, ['-m', 'http.server', '5175', '--bind', '127.0.0.1', '--directory', 'dist/web'], { windowsHide: true, stdio: 'ignore' });
let serverError;
server.on('error', error => { serverError = error; });
try {
  let ready = false;
  for (let attempt = 0; attempt < 50; attempt++) {
    if (serverError) throw serverError;
    if (server.exitCode !== null) throw Error('Test HTTP server exited; port 5175 may already be in use');
    try { const response = await fetch('http://127.0.0.1:5175'); if (response.ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  if (!ready) throw Error('Test HTTP server did not become ready');
  for (const script of ['test/link_menu_smoke.py', 'test/guide_smoke.py', 'test/ui_smoke.py', 'test/diagram_smoke.py', 'test/workspace_smoke.py', 'test/composer_smoke.py', 'test/continuation_smoke.py', 'test/optimistic_smoke.py', 'test/desktop_smoke.py']) {
    const result = spawnSync(python, [script], { windowsHide: true, stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) throw Error(`${script} failed (${result.status})`);
  }
} finally { server.kill(); }
