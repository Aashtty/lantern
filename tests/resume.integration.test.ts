import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { hashBytes, hashFile, verifyChunks } from '../src/hash';
import { CHUNK_SIZE, countChunks, decodeChunk, encodeChunk, type Offer } from '../src/protocol';
import { checkStorage, deleteTransfer, getTransfer, nextMissing, saveOffer, setComplete, storeVerifiedChunk, storedChunks } from '../src/storage';

const id = 'c'.repeat(32);
function demo(size = CHUNK_SIZE * 24 + 13) { const bytes = new Uint8Array(size); for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 17 + 19) % 251; return bytes; }
async function setup(bytes: Uint8Array, wrongHash = false) {
  const blob = new Blob([bytes as BlobPart]);
  const offer: Offer = { v: 1, kind: 'offer', transferId: id, name: 'demo.bin', mime: 'application/octet-stream', size: bytes.length, hash: wrongHash ? '0'.repeat(64) : await hashFile(blob), chunkSize: CHUNK_SIZE, chunks: countChunks(bytes.length) };
  await saveOffer(offer, true); return { blob, offer };
}
async function sendChunk(blob: Blob, offer: Offer, index: number) {
  const bytes = new Uint8Array(await blob.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE).arrayBuffer());
  const received = decodeChunk(encodeChunk(offer.transferId, index, hashBytes(bytes), bytes));
  expect(hashBytes(received.bytes)).toBe(received.hash);
  await storeVerifiedChunk(received.transferId, received.index, received.hash, received.bytes);
}
describe('interrupted transfer and storage', () => {
  beforeEach(async () => { await deleteTransfer(id); });
  it('reconnects and sends only missing chunks', async () => {
    const bytes = demo(); const { blob, offer } = await setup(bytes);
    const firstHalf = Math.floor(offer.chunks / 2);
    for (let i = 0; i < firstHalf; i++) await sendChunk(blob, offer, i);
    const before = (await getTransfer(id))!;
    expect(before.verified.length).toBe(firstHalf);
    const bytesBefore = before.verified.length * CHUNK_SIZE;
    // A new session reads the persisted manifest and requests only gaps.
    const sentAfterReconnect: number[] = [];
    let resumed = (await getTransfer(id))!;
    while (resumed.verified.length < offer.chunks) {
      const requested = nextMissing(resumed);
      for (const index of requested) { sentAfterReconnect.push(index); await sendChunk(blob, offer, index); }
      resumed = (await getTransfer(id))!;
    }
    expect(sentAfterReconnect).toEqual(Array.from({ length: offer.chunks - firstHalf }, (_, i) => i + firstHalf));
    expect(sentAfterReconnect.some(i => i < firstHalf)).toBe(false);
    expect(await verifyChunks(storedChunks(id, offer.chunks), offer.hash)).toBe(true);
    await setComplete(id); expect((await getTransfer(id))?.complete).toBe(true);
    expect(bytesBefore).toBe(firstHalf * CHUNK_SIZE);
    expect(bytes.length - bytesBefore).toBe(offer.size - bytesBefore);
  });
  it('never marks a complete hash mismatch as complete', async () => {
    const { blob, offer } = await setup(demo(CHUNK_SIZE * 2 + 7), true);
    for (let i = 0; i < offer.chunks; i++) await sendChunk(blob, offer, i);
    expect(await verifyChunks(storedChunks(id, offer.chunks), offer.hash)).toBe(false);
    expect((await getTransfer(id))?.complete).toBe(false);
  });
  it('reports insufficient available browser storage', async () => {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { storage: { estimate: async () => ({ quota: 100, usage: 90 }) } } });
    expect((await checkStorage(50)).ok).toBe(false);
  });
});
