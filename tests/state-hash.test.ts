import { describe, expect, it } from 'vitest';
import { hashBytes, hashFile, verifyChunks } from '../src/hash';
import { CHUNK_SIZE, type Offer } from '../src/protocol';
import { missingIndexes, recordVerified, transitionTransfer, verifiedBytes, type TransferState } from '../src/state';
const offer: Offer = { v: 1, kind: 'offer', transferId: 'a'.repeat(32), name: 'test.bin', mime: 'application/octet-stream', size: CHUNK_SIZE * 2 + 11, hash: 'b'.repeat(64), chunkSize: CHUNK_SIZE, chunks: 3 };
describe('transfer state and hashing', () => {
  it('tracks missing chunks and exact verified bytes', () => {
    let state: TransferState = { offer, phase: 'accepted', verified: [] };
    state = recordVerified(state, 2);
    state = recordVerified(state, 0);
    state = recordVerified(state, 2);
    expect(state.verified).toEqual([0, 2]);
    expect(verifiedBytes(offer.size, CHUNK_SIZE, state.verified)).toBe(CHUNK_SIZE + 11);
    expect(missingIndexes(3, state.verified)).toEqual([1]);
    expect(() => recordVerified(state, 3)).toThrow();
  });
  it('enforces approval and verification transitions', () => {
    const offered: TransferState = { offer, phase: 'offered', verified: [] };
    expect(transitionTransfer(offered, { kind: 'reject' }).phase).toBe('rejected');
    let accepted = transitionTransfer(offered, { kind: 'accept' });
    expect(() => transitionTransfer(accepted, { kind: 'complete' })).toThrow();
    accepted = transitionTransfer(accepted, { kind: 'pause' });
    accepted = transitionTransfer(accepted, { kind: 'resume' });
    for (let i = 0; i < offer.chunks; i++) accepted = transitionTransfer(accepted, { kind: 'chunk', index: i });
    accepted = transitionTransfer(accepted, { kind: 'verify' });
    expect(transitionTransfer(accepted, { kind: 'complete' }).phase).toBe('complete');
  });
  it('verifies a complete SHA-256 stream and rejects corruption', async () => {
    const data = new Uint8Array([1, 2, 3, 4, 5]);
    const digest = hashBytes(data);
    expect(await hashFile(new Blob([data]))).toBe(digest);
    async function* intact() { yield data.slice(0, 2); yield data.slice(2); }
    async function* corrupt() { yield data.slice(0, 2); yield new Uint8Array([9, 4, 5]); }
    expect(await verifyChunks(intact(), digest)).toBe(true);
    expect(await verifyChunks(corrupt(), digest)).toBe(false);
  });
});
