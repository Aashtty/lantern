import { hashBytes } from './hash';
export function pairingCode(localSdp: string, remoteSdp: string): string {
  const fingerprint = (sdp: string) => {
    const match = sdp.match(/^a=fingerprint:sha-256\s+([0-9a-f:]+)$/im);
    if (!match) throw new Error('Missing WebRTC certificate fingerprint');
    return match[1].toLowerCase();
  };
  const combined = [fingerprint(localSdp), fingerprint(remoteSdp)].sort().join('|');
  return String(parseInt(hashBytes(new TextEncoder().encode(combined)).slice(0, 10), 16) % 1_000_000).padStart(6, '0');
}
