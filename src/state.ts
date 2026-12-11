import { countChunks, type Offer, REQUEST_WINDOW } from './protocol';

export type TransferPhase = 'offered' | 'accepted' | 'transferring' | 'paused' | 'verifying' | 'complete' | 'mismatch' | 'rejected';
export type TransferState = { offer: Offer; phase: TransferPhase; verified: number[] };
export type TransferEvent = { kind: 'accept' | 'reject' | 'pause' | 'resume' | 'verify' | 'complete' | 'mismatch' } | { kind: 'chunk'; index: number };
export function transitionTransfer(state: TransferState, event: TransferEvent): TransferState {
  switch (event.kind) {
    case 'accept': if (state.phase !== 'offered') throw new Error('Cannot accept now'); return { ...state, phase: 'accepted' };
    case 'reject': if (state.phase !== 'offered') throw new Error('Cannot reject now'); return { ...state, phase: 'rejected' };
    case 'pause': if (!['accepted', 'transferring'].includes(state.phase)) throw new Error('Cannot pause now'); return { ...state, phase: 'paused' };
    case 'resume': if (state.phase !== 'paused' && state.phase !== 'mismatch') throw new Error('Cannot resume now'); return { ...state, phase: 'transferring' };
    case 'verify': if (state.verified.length !== state.offer.chunks) throw new Error('Chunks missing'); return { ...state, phase: 'verifying' };
    case 'complete': if (state.phase !== 'verifying') throw new Error('Verify before completing'); return { ...state, phase: 'complete' };
    case 'mismatch': if (state.phase !== 'verifying' && state.phase !== 'transferring') throw new Error('Cannot report mismatch now'); return { ...state, phase: 'mismatch' };
    case 'chunk': return recordVerified(state, event.index);
  }
}
export function missingIndexes(total: number, verified: Iterable<number>, limit = REQUEST_WINDOW): number[] {
  const known = new Set(verified), out: number[] = [];
  for (let i = 0; i < total && out.length < limit; i++) if (!known.has(i)) out.push(i);
  return out;
}
export function verifiedBytes(size: number, chunkSize: number, verified: Iterable<number>): number {
  let total = 0;
  for (const i of new Set(verified)) total += Math.max(0, Math.min(chunkSize, size - i * chunkSize));
  return total;
}
export function recordVerified(state: TransferState, index: number): TransferState {
  if (!['accepted', 'transferring'].includes(state.phase)) throw new Error('Transfer is not receiving');
  if (index < 0 || index >= countChunks(state.offer.size, state.offer.chunkSize)) throw new Error('Chunk out of range');
  if (state.verified.includes(index)) return state;
  return { ...state, phase: 'transferring', verified: [...state.verified, index].sort((a, b) => a - b) };
}
