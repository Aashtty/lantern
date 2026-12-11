import { expect, it } from 'vitest';
import { sameFile } from '../src/identity';
it('requires the same name, length, and complete hash when reselecting', () => {
  const original = { name: 'file.bin', size: 42, hash: 'a'.repeat(64) };
  expect(sameFile(original, { ...original })).toBe(true);
  expect(sameFile(original, { ...original, hash: 'b'.repeat(64) })).toBe(false);
  expect(sameFile(original, { ...original, name: 'different.bin' })).toBe(false);
});
