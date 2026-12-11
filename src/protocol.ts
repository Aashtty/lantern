export const VERSION = 1 as const;
export const CHUNK_SIZE = 32 * 1024;
export const MAX_FILE_SIZE = 250_000_000;
export const MAX_CONTROL_BYTES = 16 * 1024;
export const REQUEST_WINDOW = 12;

export type Offer = { v: 1; kind: 'offer'; transferId: string; name: string; mime: string; size: number; hash: string; chunkSize: number; chunks: number };
export type Control = Offer | { v: 1; kind: 'accept'; transferId: string; verifiedBytes?: number } | { v: 1; kind: 'reject' | 'pause' | 'resume' | 'complete'; transferId: string } | { v: 1; kind: 'request'; transferId: string; indexes: number[] } | { v: 1; kind: 'ack'; transferId: string; index: number } | { v: 1; kind: 'error'; transferId: string; message: string };
export type Signal = { v: 1; kind: 'join'; role: 'host' | 'guest'; code?: string } | { v: 1; kind: 'joined'; role: 'host' | 'guest' } | { v: 1; kind: 'peer-ready' } | { v: 1; kind: 'peer-left' } | { v: 1; kind: 'pair-confirm'; confirmed: boolean } | { v: 1; kind: 'signal'; signalType: 'offer' | 'answer' | 'ice'; data: unknown } | { v: 1; kind: 'error'; message: string; retryable?: boolean };
const hex64 = /^[a-f0-9]{64}$/i;
const hex32 = /^[a-f0-9]{32}$/i;
const id = (x: unknown): x is string => typeof x === 'string' && hex32.test(x);
export const countChunks = (size: number, chunkSize = CHUNK_SIZE) => Math.ceil(size / chunkSize);
export function parseControl(raw: string): Control {
  if (new TextEncoder().encode(raw).length > MAX_CONTROL_BYTES) throw new Error('Message too large');
  let m: Record<string, unknown>;
  try { m = JSON.parse(raw); } catch { throw new Error('Invalid JSON'); }
  if (!m || m.v !== VERSION || !id(m.transferId)) throw new Error('Invalid protocol header');
  switch (m.kind) {
    case 'offer':
      if (typeof m.name !== 'string' || m.name.length < 1 || m.name.length > 255 || typeof m.mime !== 'string' || m.mime.length > 128 || typeof m.size !== 'number' || !Number.isInteger(m.size) || m.size < 0 || m.size > MAX_FILE_SIZE || !hex64.test(String(m.hash)) || m.chunkSize !== CHUNK_SIZE || m.chunks !== countChunks(m.size)) throw new Error('Invalid offer');
      return m as Offer;
    case 'accept': if (m.verifiedBytes !== undefined && (!Number.isInteger(m.verifiedBytes) || (m.verifiedBytes as number) < 0 || (m.verifiedBytes as number) > MAX_FILE_SIZE)) throw new Error('Invalid accepted bytes'); return m as Control;
    case 'reject': case 'pause': case 'resume': case 'complete': return m as Control;
    case 'request':
      if (!Array.isArray(m.indexes) || m.indexes.length > REQUEST_WINDOW || !m.indexes.every(n => Number.isInteger(n) && n >= 0 && n < 10000)) throw new Error('Invalid chunk request');
      return m as Control;
    case 'ack': if (!Number.isInteger(m.index) || (m.index as number) < 0 || (m.index as number) >= 10000) throw new Error('Invalid acknowledgment'); return m as Control;
    case 'error': if (typeof m.message !== 'string' || m.message.length > 200) throw new Error('Invalid error'); return m as Control;
    default: throw new Error('Unknown message type');
  }
}
const HEADER = 53;
export function encodeChunk(transferId: string, index: number, hash: string, bytes: Uint8Array): ArrayBuffer {
  if (!id(transferId) || !hex64.test(hash) || !Number.isInteger(index) || index < 0 || bytes.length > CHUNK_SIZE) throw new Error('Invalid chunk');
  const out = new Uint8Array(HEADER + bytes.length);
  out[0] = VERSION;
  new DataView(out.buffer).setUint32(1, index);
  for (let i = 0; i < 16; i++) out[5 + i] = parseInt(transferId.slice(i * 2, i * 2 + 2), 16);
  for (let i = 0; i < 32; i++) out[21 + i] = parseInt(hash.slice(i * 2, i * 2 + 2), 16);
  out.set(bytes, HEADER);
  return out.buffer;
}
const toHex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
export function decodeChunk(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < HEADER || bytes.length > HEADER + CHUNK_SIZE || bytes[0] !== VERSION) throw new Error('Invalid chunk packet');
  return { index: new DataView(buffer).getUint32(1), transferId: toHex(bytes.slice(5, 21)), hash: toHex(bytes.slice(21, 53)), bytes: bytes.slice(HEADER) };
}
export function randomId() { const bytes = new Uint8Array(16); crypto.getRandomValues(bytes); return toHex(bytes); }
