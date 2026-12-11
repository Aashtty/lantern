import { expect, it } from 'vitest';
import { pairingCode } from '../src/pairing';
const a = 'a=fingerprint:sha-256 AA:BB:CC\r\n';
const b = 'a=fingerprint:sha-256 11:22:33\r\n';
it('derives the same pairing code on both peers and changes for a different certificate', () => {
  expect(pairingCode(a, b)).toBe(pairingCode(b, a));
  expect(pairingCode(a, b)).not.toBe(pairingCode(a, 'a=fingerprint:sha-256 44:55:66\r\n'));
  expect(() => pairingCode(a, 'missing')).toThrow();
});
