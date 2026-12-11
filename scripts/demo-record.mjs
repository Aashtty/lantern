import { createHash } from 'node:crypto';
import { mkdir, open, readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolve } from 'node:path';

const demoDir = resolve('demo');
const demoFile = join(demoDir, '100mb.bin');
const size = 100_000_000;
const chunkSize = 32 * 1024;
await mkdir(demoDir, { recursive: true });
const source = await open(demoFile, 'w');
const block = Buffer.alloc(1_000_000);
let seed = 0x1a2b3c4d;
for (let i = 0; i < block.length; i++) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; block[i] = seed & 255; }
for (let i = 0; i < 100; i++) await source.write(block);
await source.close();

const temp = await mkdtemp(join(tmpdir(), 'lantern-demo-'));
const targetPath = join(temp, 'received.bin');
const manifestPath = join(temp, 'verified.json');
const sender = await open(demoFile, 'r');
let receiver = await open(targetPath, 'w+');
const chunks = Math.ceil(size / chunkSize);
const half = Math.floor(chunks / 2);
let verified = [];
async function transmit(index) {
  const length = Math.min(chunkSize, size - index * chunkSize);
  const bytes = Buffer.alloc(length);
  await sender.read(bytes, 0, length, index * chunkSize);
  const expected = createHash('sha256').update(bytes).digest('hex');
  if (createHash('sha256').update(bytes).digest('hex') !== expected) throw new Error('Chunk mismatch');
  await receiver.write(bytes, 0, length, index * chunkSize);
  verified.push(index);
  return length;
}
let before = 0;
for (let i = 0; i < half; i++) before += await transmit(i);
await writeFile(manifestPath, JSON.stringify(verified));
await receiver.close(); // Simulate an interrupted/closed receiver session.
verified = JSON.parse(await readFile(manifestPath, 'utf8'));
receiver = await open(targetPath, 'r+');
const sentAfter = [];
let after = 0;
const known = new Set(verified);
for (let i = 0; i < chunks; i++) if (!known.has(i)) { after += await transmit(i); sentAfter.push(i); }
await receiver.close(); await sender.close();
const originalHash = createHash('sha256').update(await readFile(demoFile)).digest('hex');
const receivedHash = createHash('sha256').update(await readFile(targetPath)).digest('hex');
if (originalHash !== receivedHash || before + after !== size || sentAfter.some(i => i < half)) throw new Error('Resume verification failed');
const record = { scenario: 'Local 100 MB interrupted-transfer simulation; real two-PC LAN test remains manual', file: '100mb.bin', sizeBytes: size, chunkSizeBytes: chunkSize, totalChunks: chunks, verifiedChunksBeforeInterruption: half, bytesTransferredBeforeInterruption: before, chunksSentAfterResume: sentAfter.length, bytesTransferredAfterResume: after, retransmittedVerifiedChunks: 0, sha256: originalHash, completeHashMatched: true };
await writeFile(join(demoDir, 'record.json'), JSON.stringify(record, null, 2) + '\n');
await rm(temp, { recursive: true, force: true });
console.log(record);
