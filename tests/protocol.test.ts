import { describe, expect, it } from 'vitest';
import { CHUNK_SIZE, countChunks, decodeChunk, encodeChunk, parseControl, type Offer } from '../src/protocol';
const id = 'a'.repeat(32), hash = 'b'.repeat(64);
const offer: Offer = { v: 1, kind: 'offer', transferId: id, name: 'photo.png', mime: 'image/png', size: 12345, hash, chunkSize: CHUNK_SIZE, chunks: 1 };
describe('versioned protocol', () => {
  it('validates all control message types', () => {
    const messages = [offer, { v: 1, kind: 'accept', transferId: id, verifiedBytes: 123 }, ...['reject','pause','resume','complete'].map(kind => ({ v: 1, kind, transferId: id })), { v: 1, kind: 'request', transferId: id, indexes: [0, 1] }, { v: 1, kind: 'ack', transferId: id, index: 0 }, { v: 1, kind: 'error', transferId: id, message: 'bad chunk' }];
    for (const message of messages) expect(parseControl(JSON.stringify(message)).kind).toBe(message.kind);
  });
  it('rejects malformed, oversized, and unsupported messages', () => {
    expect(() => parseControl('{')).toThrow();
    expect(() => parseControl(JSON.stringify({ ...offer, v: 2 }))).toThrow();
    expect(() => parseControl(JSON.stringify({ ...offer, chunks: 9 }))).toThrow();
    expect(() => parseControl(JSON.stringify({ ...offer, size: 251 * 1024 * 1024 }))).toThrow();
    expect(() => parseControl(JSON.stringify({ ...offer, kind: 'delete-local-file' }))).toThrow();
    expect(() => parseControl(JSON.stringify({ ...offer, name: 'x'.repeat(20000) }))).toThrow();
  });
  it('bounds and decodes binary chunks', () => {
    const bytes = new Uint8Array([1, 2, 3]);
    expect(decodeChunk(encodeChunk(id, 7, hash, bytes))).toEqual({ index: 7, transferId: id, hash, bytes });
    expect(() => encodeChunk(id, 0, hash, new Uint8Array(CHUNK_SIZE + 1))).toThrow();
    expect(() => decodeChunk(new ArrayBuffer(3))).toThrow();
    expect(countChunks(CHUNK_SIZE + 1)).toBe(2);
  });
});
