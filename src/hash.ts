import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { CHUNK_SIZE } from './protocol';

export const hashBytes = (bytes: Uint8Array) => bytesToHex(sha256(bytes));
export async function hashFile(file: Blob, onProgress?: (progress: number) => void): Promise<string> {
  const hasher = sha256.create();
  const step = 1024 * 1024;
  for (let offset = 0; offset < file.size; offset += step) {
    hasher.update(new Uint8Array(await file.slice(offset, offset + step).arrayBuffer()));
    onProgress?.(Math.min(1, (offset + step) / file.size));
  }
  if (file.size === 0) onProgress?.(1);
  return bytesToHex(hasher.digest());
}
export async function verifyChunks(chunks: AsyncIterable<Uint8Array>, expected: string): Promise<boolean> {
  const hasher = sha256.create();
  for await (const bytes of chunks) hasher.update(bytes);
  return bytesToHex(hasher.digest()) === expected;
}
export async function readChunk(file: Blob, index: number) { return new Uint8Array(await file.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE).arrayBuffer()); }
