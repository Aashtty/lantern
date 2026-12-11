import { readdir, copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const source = resolve('desktop-dist'), target = resolve('website/downloads');
const releaseBaseUrl = process.env.RELEASE_BASE_URL?.replace(/\/$/, '');
if (!releaseBaseUrl) { await rm(target, { recursive: true, force: true }); await mkdir(target, { recursive: true }); }
const files = await readdir(source).catch(() => []);
const downloads = {};
const choices = {};
for (const file of files) {
  if (!/\.(dmg|exe|AppImage)$/.test(file) && !/^Lantern-Share-(Windows|Linux)-.*\.zip$/.test(file)) continue;
  const arch = /arm64|aarch64/i.test(file) ? 'arm64' : 'x64';
  const platform = file.endsWith('.dmg') ? 'mac' : file.endsWith('.exe') || file.includes('-Windows-') ? 'win' : 'linux';
  const id = `${platform}-${arch}`;
  const priority = /Setup.*\.exe$/i.test(file) ? 3 : file.endsWith('.zip') ? 1 : 2;
  if (choices[id] && choices[id].priority >= priority) continue;
  choices[id] = { file, priority };
}
for (const [id, { file }] of Object.entries(choices)) {
  if (!releaseBaseUrl) await copyFile(resolve(source, file), resolve(target, file));
  downloads[id] = { url: releaseBaseUrl ? `${releaseBaseUrl}/${encodeURIComponent(file)}` : `./downloads/${encodeURIComponent(file)}`, label: file.endsWith('.zip') ? 'Download portable ZIP' : 'Download installer' };
}
await writeFile(resolve('website/downloads.json'), JSON.stringify({ downloads }, null, 2) + '\n');
await writeFile(resolve('website/downloads.js'), `window.LANTERN_DOWNLOADS = ${JSON.stringify(downloads, null, 2)};\n`);
console.log(`Prepared website with ${Object.keys(downloads).length} installer(s).`);
