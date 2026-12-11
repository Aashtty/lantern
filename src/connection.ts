import type { Signal } from './protocol';
import { pairingCode } from './pairing';

export type ConnectionEvents = {
  onSignal: (message: Signal) => void;
  onChannel: (channel: RTCDataChannel) => void;
  onPairingCode: (code: string) => void;
  onDisconnect: () => void;
  onError: (message: string) => void;
};
export class PeerConnection {
  private ws?: WebSocket;
  private pc?: RTCPeerConnection;
  private pendingIce: RTCIceCandidateInit[] = [];
  private disconnectTimer?: number;
  private stopped = false;
  private retry?: number;
  constructor(private role: 'host' | 'guest', private code: string | undefined, private events: ConnectionEvents) {}
  start() { this.stopped = false; this.connectSignal(); }
  stop() { this.stopped = true; clearTimeout(this.retry); this.ws?.close(); this.closePeer(); }
  confirm() { this.send({ v: 1, kind: 'pair-confirm', confirmed: true }); }
  private send(message: Signal) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message)); }
  private connectSignal() {
    if (this.stopped) return;
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/signal`);
    this.ws = ws;
    ws.onopen = () => this.send({ v: 1, kind: 'join', role: this.role, code: this.code });
    ws.onmessage = async event => {
      let message: Signal;
      try { message = JSON.parse(event.data); } catch { return; }
      if (message.v !== 1 || typeof message.kind !== 'string') return;
      try {
        this.events.onSignal(message);
        if (message.kind === 'error' && message.retryable) { ws.close(); return; }
        if (message.kind === 'peer-ready') await this.createPeer();
        if (message.kind === 'peer-left') { this.closePeer(); this.events.onDisconnect(); }
        if (message.kind === 'signal') await this.handleSignal(message);
      } catch (error) { this.events.onError(`Connection setup failed: ${String((error as Error).message || error)}`); this.ws?.close(); }
    };
    ws.onclose = () => { if (!this.stopped) { this.closePeer(); this.events.onDisconnect(); this.retry = window.setTimeout(() => this.connectSignal(), 2000); } };
  }
  private async createPeer() {
    this.closePeer();
    const pc = new RTCPeerConnection({ iceServers: [] });
    this.pc = pc;
    pc.onicecandidate = event => { if (event.candidate) this.send({ v: 1, kind: 'signal', signalType: 'ice', data: event.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') clearTimeout(this.disconnectTimer);
      if (pc.connectionState === 'failed') { this.events.onDisconnect(); this.ws?.close(); }
      if (pc.connectionState === 'disconnected') {
        clearTimeout(this.disconnectTimer);
        this.disconnectTimer = window.setTimeout(() => { if (this.pc === pc && pc.connectionState === 'disconnected') { this.events.onDisconnect(); this.ws?.close(); } }, 2500);
      }
    };
    if (this.role === 'host') {
      this.bindChannel(pc.createDataChannel('lantern-file', { ordered: true }));
      const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
      this.send({ v: 1, kind: 'signal', signalType: 'offer', data: pc.localDescription?.toJSON() });
    } else pc.ondatachannel = event => this.bindChannel(event.channel);
  }
  private bindChannel(channel: RTCDataChannel) { channel.binaryType = 'arraybuffer'; channel.onopen = () => this.events.onChannel(channel); channel.onclose = () => { this.events.onDisconnect(); if (this.pc?.connectionState === 'connected') this.ws?.close(); }; }
  private async handleSignal(message: Extract<Signal, { kind: 'signal' }>) {
    const pc = this.pc;
    if (!pc) return;
    try {
      if (message.signalType === 'offer' && this.role === 'guest') {
        await pc.setRemoteDescription(message.data as RTCSessionDescriptionInit);
        await this.flushIce(pc);
        const answer = await pc.createAnswer(); await pc.setLocalDescription(answer);
        this.emitPairingCode(pc);
        this.send({ v: 1, kind: 'signal', signalType: 'answer', data: pc.localDescription?.toJSON() });
      } else if (message.signalType === 'answer' && this.role === 'host') { await pc.setRemoteDescription(message.data as RTCSessionDescriptionInit); await this.flushIce(pc); this.emitPairingCode(pc); }
      else if (message.signalType === 'ice' && message.data) { if (pc.remoteDescription) await pc.addIceCandidate(message.data as RTCIceCandidateInit); else this.pendingIce.push(message.data as RTCIceCandidateInit); }
    } catch (error) { this.events.onError(`WebRTC setup failed: ${String((error as Error).message || error)}`); this.ws?.close(); }
  }
  private emitPairingCode(pc: RTCPeerConnection) { if (pc.localDescription?.sdp && pc.remoteDescription?.sdp) this.events.onPairingCode(pairingCode(pc.localDescription.sdp, pc.remoteDescription.sdp)); }
  private async flushIce(pc: RTCPeerConnection) { for (const candidate of this.pendingIce.splice(0)) await pc.addIceCandidate(candidate); }
  private closePeer() { clearTimeout(this.disconnectTimer); this.pendingIce = []; this.pc?.close(); this.pc = undefined; }
}
export async function waitForBuffer(channel: RTCDataChannel, limit = 512 * 1024) {
  if (channel.readyState !== 'open') throw new Error('Connection closed');
  if (channel.bufferedAmount < limit) return;
  channel.bufferedAmountLowThreshold = limit / 2;
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => { cleanup(); reject(new Error('Connection stalled')); }, 15000);
    const close = () => { cleanup(); reject(new Error('Connection closed')); };
    const low = () => { cleanup(); resolve(); };
    const cleanup = () => { clearTimeout(timeout); channel.removeEventListener('bufferedamountlow', low); channel.removeEventListener('close', close); };
    channel.addEventListener('bufferedamountlow', low, { once: true }); channel.addEventListener('close', close, { once: true });
  });
}
