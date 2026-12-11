import { build } from 'esbuild';
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
const release = new URL('../release/', import.meta.url);
await rm(release, { recursive: true, force: true });
await mkdir(release, { recursive: true });
await build({ entryPoints: ['server/index.mjs'], bundle: true, platform: 'node', format: 'esm', target: 'node20', outfile: 'release/lantern.mjs', packages: 'bundle', banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' } });
await cp(new URL('../dist/', import.meta.url), new URL('../release/dist/', import.meta.url), { recursive: true });
if (existsSync(new URL('../demo/100mb.bin', import.meta.url))) { await mkdir(new URL('demo/', release)); await cp(new URL('../demo/100mb.bin', import.meta.url), new URL('demo/100mb.bin', release)); }
await writeFile(new URL('START-HERE.txt', release), `Lantern Share — offline LAN file sharing

Install Node.js 20 or newer on the host PC.
In this folder run one command: node lantern.mjs
On Windows PowerShell: node .\\lantern.mjs
Open the printed Host PC URL on the host.
Open the printed Second PC LAN URL on the other computer.
Use the six-digit room code or the invite link on the host page.
Compare pairing codes and approve on both PCs before sending.
Keep this terminal running and both PCs on the same Wi-Fi or LAN.
No internet, account, STUN, or TURN service is needed.
`);
console.log('Packaged release/. Copy that folder to the host and run: node lantern.mjs');
