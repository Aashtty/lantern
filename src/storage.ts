import { openDB, type DBSchema } from 'idb';
import type { Offer } from './protocol';
import { missingIndexes, verifiedBytes } from './state';

export type StoredTransfer = { offer: Offer; accepted: boolean; verified: number[]; chunkHashes: Record<number, string>; complete: boolean };
interface Schema extends DBSchema {
  transfers: { key: string; value: StoredTransfer };
  chunks: { key: [string, number]; value: Uint8Array };
}
const db = () => openDB<Schema>('lantern-transfers-v1', 1, { upgrade(database) { database.createObjectStore('transfers'); database.createObjectStore('chunks'); } });
export async function checkStorage(size: number): Promise<{ ok: boolean; detail: string }> {
  try {
    const database = await db(); database.close();
    const estimate = await navigator.storage?.estimate?.();
    if (estimate?.quota != null && estimate.usage != null && estimate.quota - estimate.usage < size * 1.1) return { ok: false, detail: 'Not enough browser storage is available for this file.' };
    return { ok: true, detail: estimate ? 'Storage is available.' : 'Storage space could not be estimated; the browser may still enforce a quota.' };
  } catch { return { ok: false, detail: 'Browser storage is unavailable. Try a regular browser window.' }; }
}
export async function getTransfer(id: string) { const database = await db(); const value = await database.get('transfers', id); database.close(); return value; }
export async function listTransfers() { const database = await db(); const values = await database.getAll('transfers'); database.close(); return values; }
export async function saveOffer(offer: Offer, accepted: boolean) {
  const database = await db();
  try {
    const old = await database.get('transfers', offer.transferId);
    if (old && (old.offer.hash !== offer.hash || old.offer.size !== offer.size || old.offer.chunkSize !== offer.chunkSize)) throw new Error('Transfer ID conflicts with stored data');
    const value: StoredTransfer = old ? { ...old, accepted: old.accepted || accepted } : { offer, accepted, verified: [], chunkHashes: {}, complete: false };
    await database.put('transfers', value, offer.transferId); return value;
  } finally { database.close(); }
}
export async function storeVerifiedChunk(id: string, index: number, hash: string, bytes: Uint8Array) {
  const database = await db();
  try {
    const tx = database.transaction(['transfers', 'chunks'], 'readwrite');
    const state = await tx.objectStore('transfers').get(id);
    if (!state?.accepted) { tx.abort(); throw new Error('Transfer was not accepted'); }
    if (!state.verified.includes(index)) {
      state.verified.push(index);
      state.verified.sort((a, b) => a - b);
      state.chunkHashes[index] = hash;
      await tx.objectStore('chunks').put(bytes, [id, index]);
      await tx.objectStore('transfers').put(state, id);
    }
    await tx.done; return state;
  } finally { database.close(); }
}
export async function* storedChunks(id: string, count: number): AsyncGenerator<Uint8Array> {
  const database = await db();
  try { for (let i = 0; i < count; i++) { const chunk = await database.get('chunks', [id, i]); if (!chunk) throw new Error(`Missing chunk ${i}`); yield chunk; } }
  finally { database.close(); }
}
export async function assembleFile(id: string, count: number, type: string) { const parts: BlobPart[] = []; for await (const chunk of storedChunks(id, count)) parts.push(chunk as BlobPart); return new Blob(parts, { type }); }
export async function setComplete(id: string) { const database = await db(); const state = await database.get('transfers', id); if (state) { state.complete = true; await database.put('transfers', state, id); } database.close(); }
export async function deleteTransfer(id: string) {
  const database = await db();
  try { const tx = database.transaction(['transfers', 'chunks'], 'readwrite'); const state = await tx.objectStore('transfers').get(id); if (state) { for (let i = 0; i < state.offer.chunks; i++) await tx.objectStore('chunks').delete([id, i]); await tx.objectStore('transfers').delete(id); } await tx.done; }
  finally { database.close(); }
}
export async function resetChunks(id: string) {
  const database = await db();
  try { const tx = database.transaction(['transfers', 'chunks'], 'readwrite'); const state = await tx.objectStore('transfers').get(id); if (state) { for (const i of state.verified) await tx.objectStore('chunks').delete([id, i]); state.verified = []; state.chunkHashes = {}; state.complete = false; await tx.objectStore('transfers').put(state, id); } await tx.done; }
  finally { database.close(); }
}
export function nextMissing(state: StoredTransfer) { return missingIndexes(state.offer.chunks, state.verified); }
export function storedBytes(state: StoredTransfer) { return verifiedBytes(state.offer.size, state.offer.chunkSize, state.verified); }
