export type FileIdentity = { name: string; size: number; hash: string };
export function sameFile(expected: FileIdentity, actual: FileIdentity) { return expected.name === actual.name && expected.size === actual.size && expected.hash === actual.hash; }
