import { spawn, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const node = process.execPath;
const vite = resolve('node_modules/vite/bin/vite.js');
const firstBuild = spawnSync(node, [vite, 'build'], { stdio: 'inherit' });
if (firstBuild.status !== 0) process.exit(firstBuild.status || 1);

const children = [];
let stopping = false;
function launch(label, args) {
  const child = spawn(node, args, { stdio: 'inherit' });
  children.push(child);
  child.on('exit', code => { if (!stopping) { console.error(`${label} stopped (${code ?? 'unknown'}). Stopping development services.`); stop(code || 1); } });
}
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  process.exitCode = code;
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
launch('LAN server', [resolve('server/index.mjs')]);
launch('Guest site builder', [vite, 'build', '--watch']);
launch('Host Vite server', [vite, '--host', '127.0.0.1', '--port', '5173']);
console.log('\nDevelopment: host opens http://localhost:5173. The second PC opens the LAN address printed by the LAN server (port 4173). Refresh the second PC after source edits.\n');
