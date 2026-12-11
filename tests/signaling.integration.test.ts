import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { resolve } from 'node:path';
import WebSocket from 'ws';
import { describe, expect, it } from 'vitest';

function nextMessage(ws: WebSocket, kind: string): Promise<Record<string, unknown>> {
  return new Promise((done, reject) => {
    const timer = setTimeout(() => { ws.off('message', receive); reject(new Error(`Timed out waiting for ${kind}`)); }, 3000);
    function receive(raw: WebSocket.RawData) { const message = JSON.parse(raw.toString()); if (message.kind === kind) { clearTimeout(timer); ws.off('message', receive); done(message); } }
    ws.on('message', receive);
  });
}
function opened(url: string): Promise<WebSocket> { return new Promise((done, reject) => { const ws = new WebSocket(url); ws.once('open', () => done(ws)); ws.once('error', reject); }); }
function startServer(port: number): Promise<{ process: ChildProcessWithoutNullStreams; code: string }> {
  return new Promise((done, reject) => {
    const process = spawn(globalThis.process.execPath, [resolve('server/index.mjs')], { env: { ...globalThis.process.env, PORT: String(port) }, cwd: resolve('.') });
    const timer = setTimeout(() => reject(new Error('Server did not start')), 5000);
    let output = '';
    process.stdout.on('data', chunk => { output += chunk.toString(); const match = output.match(/Room code: (\d{6})/); if (match) { clearTimeout(timer); done({ process, code: match[1] }); } });
    process.once('error', reject);
  });
}
describe('local signaling server', () => {
  it('serves a private host code, rejects wrong codes, and reports disconnects', async () => {
    const port = 50000 + Math.floor(Math.random() * 10000), server = await startServer(port);
    const sockets: WebSocket[] = [];
    try {
      const session = await (await fetch(`http://127.0.0.1:${port}/api/session`)).json() as { host: boolean; code: string };
      expect(session.host).toBe(true); expect(session.code).toBe(server.code);
      const url = `ws://127.0.0.1:${port}/signal`;
      const host = await opened(url); sockets.push(host);
      const hostJoined = nextMessage(host, 'joined'); host.send(JSON.stringify({ v: 1, kind: 'join', role: 'host' })); await hostJoined;
      const wrong = await opened(url); sockets.push(wrong);
      const denied = nextMessage(wrong, 'error'); wrong.send(JSON.stringify({ v: 1, kind: 'join', role: 'guest', code: '000000' }));
      expect((await denied).message).toMatch(/Wrong|expired/);
      const guest = await opened(url); sockets.push(guest);
      const hostReady = nextMessage(host, 'peer-ready'), guestReady = nextMessage(guest, 'peer-ready');
      guest.send(JSON.stringify({ v: 1, kind: 'join', role: 'guest', code: server.code }));
      await hostReady; await guestReady;
      const left = nextMessage(guest, 'peer-left'); host.close(); await left;
      const closed = new Promise<void>(done => guest.once('close', () => done())); server.process.kill(); await closed;
    } finally { sockets.forEach(ws => ws.close()); server.process.kill(); }
  });
});
