import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowDownToLine, ArrowRight, Check, CircleHelp, Copy, FileArchive, FileCheck2, FileUp, Fingerprint, Link2, LockKeyhole, Monitor, Laptop, Pause, Play, RotateCcw, Send, ShieldCheck, Sparkles, Trash2, Wifi, WifiOff, X } from 'lucide-react';
import { PeerConnection, waitForBuffer } from './connection';
import { hashBytes, hashFile, readChunk, verifyChunks } from './hash';
import { sameFile } from './identity';
import { CHUNK_SIZE, countChunks, decodeChunk, encodeChunk, MAX_FILE_SIZE, parseControl, randomId, type Control, type Offer, type Signal } from './protocol';
import { assembleFile, checkStorage, deleteTransfer, getTransfer, listTransfers, nextMissing, resetChunks, saveOffer, setComplete, storeVerifiedChunk, storedBytes, storedChunks, type StoredTransfer } from './storage';
import './styles.css';

type HostInfo = { host: boolean; code: string | null; addresses: string[]; expires: number };
type Stage = 'idle' | 'hashing' | 'offered' | 'waiting' | 'transferring' | 'paused' | 'verifying' | 'complete' | 'mismatch' | 'rejected';
type Pending = { transferId: string; name: string; size: number; mime: string; hash: string };
const pendingKey = 'lantern-outgoing-v1';
const guestRoomKey = 'lantern-guest-room-v1';
const formatBytes = (n: number) => n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : n >= 1_000 ? `${(n / 1_000).toFixed(1)} KB` : `${Math.round(n)} B`;
const safeName = (name: string) => name.replace(/[\\/\x00-\x1f]/g, '_').slice(0, 255);
function getPending(): Pending | null { try { return JSON.parse(localStorage.getItem(pendingKey) || 'null'); } catch { return null; } }
function setPending(value: Pending | null) { try { if (value) localStorage.setItem(pendingKey, JSON.stringify(value)); else localStorage.removeItem(pendingKey); } catch { /* Private mode may block local storage. */ } }
function App() {
  const [info, setInfo] = useState<HostInfo | null>(null);
  const [serverUnavailable, setServerUnavailable] = useState(false);
  const [addressChoice, setAddressChoice] = useState('');
  const [role, setRole] = useState<'host' | 'guest' | null>(null);
  const [roomInput, setRoomInput] = useState(() => { try { return (new URLSearchParams(location.search).get('room') || localStorage.getItem(guestRoomKey) || '').replace(/\D/g, '').slice(0, 6); } catch { return ''; } });
  const [joined, setJoined] = useState(false);
  const [peerOnline, setPeerOnline] = useState(false);
  const [channelOpen, setChannelOpen] = useState(false);
  const [pairCode, setPairCode] = useState('');
  const [localConfirmed, setLocalConfirmed] = useState(false);
  const [remoteConfirmed, setRemoteConfirmed] = useState(false);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [incoming, setIncoming] = useState<Offer | null>(null);
  const [stage, setStage] = useState<Stage>('idle');
  const [bytes, setBytes] = useState(0);
  const [speed, setSpeed] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPendingState] = useState<Pending | null>(getPending);
  const [compat, setCompat] = useState<string[]>([]);
  const [storageWarning, setStorageWarning] = useState('');
  const [copied, setCopied] = useState(false);
  const [stored, setStored] = useState<StoredTransfer | null>(null);
  const [hashingFile, setHashingFile] = useState<{ name: string; size: number } | null>(null);
  const connection = useRef<PeerConnection | null>(null);
  const channel = useRef<RTCDataChannel | null>(null);
  const file = useRef<File | null>(null);
  const currentOffer = useRef<Offer | null>(null);
  const incomingRef = useRef<Offer | null>(null);
  const storedRef = useRef<StoredTransfer | null>(null);
  const confirmedLocal = useRef(false);
  const confirmedRemote = useRef(false);
  const offeredOnChannel = useRef(false);
  const inFlight = useRef(new Set<number>());
  const acknowledged = useRef(new Set<number>());
  const paused = useRef(false);
  const verifying = useRef(false);
  const lastSample = useRef({ at: 0, bytes: 0 });
  const progressBytes = useRef(0);
  const onControl = useRef<(m: Control) => Promise<void>>(async () => {});
  const onChunk = useRef<(buffer: ArrayBuffer) => Promise<void>>(async () => {});
  const paired = localConfirmed && remoteConfirmed;

  useEffect(() => {
    const missing = [typeof RTCPeerConnection === 'undefined' && 'WebRTC', typeof indexedDB === 'undefined' && 'IndexedDB', (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') && 'secure random numbers', typeof WebSocket === 'undefined' && 'WebSocket'].filter(Boolean) as string[];
    try { localStorage.setItem('lantern-storage-check', '1'); localStorage.removeItem('lantern-storage-check'); } catch { setStorageWarning('This browser does not allow persistent local storage. A sender refresh may prevent resuming; try a regular browser window.'); }
    setCompat(missing);
    const loadSession = () => fetch('/api/session').then(r => { if (!r.ok) throw new Error('Session unavailable'); return r.json(); }).then((data: HostInfo) => { setInfo(data); setServerUnavailable(false); setError(previous => previous.includes('server is unavailable') ? '' : previous); if (data.host) setRole('host'); }).catch(() => { setServerUnavailable(true); setError('The local server is unavailable. Start it from the terminal, then reload this page.'); });
    void loadSession();
    const refresh = setInterval(() => { void loadSession(); }, 30000);
    listTransfers().then(records => { if (records.length) { const record = records[0]; storedRef.current = record; setStored(record); setOffer(record.offer); setBytes(storedBytes(record)); setStage(record.complete ? 'complete' : record.accepted ? 'paused' : 'idle'); } }).catch(() => setStorageWarning('IndexedDB storage is unavailable. Receiving files requires a regular browser window with storage enabled.'));
    return () => clearInterval(refresh);
  }, []);

  function reportProgress(value: number) {
    const now = performance.now(); const previous = lastSample.current;
    if (previous.at && now - previous.at > 350) { setSpeed(Math.max(0, (value - previous.bytes) / ((now - previous.at) / 1000))); lastSample.current = { at: now, bytes: value }; }
    else if (!previous.at) lastSample.current = { at: now, bytes: value };
    setBytes(value);
    progressBytes.current = value;
  }
  function send(message: Control) { if (channel.current?.readyState === 'open') channel.current.send(JSON.stringify(message)); }
  function requestMissing(record: StoredTransfer) {
    if (paused.current || channel.current?.readyState !== 'open') return;
    const indexes = nextMissing(record).filter(i => !inFlight.current.has(i));
    // Keep the window full even when the first missing indexes are already in flight.
    if (indexes.length < 12) {
      const known = new Set(record.verified); const wanted = new Set(indexes);
      for (let i = 0; i < record.offer.chunks && indexes.length + inFlight.current.size < 12; i++) if (!known.has(i) && !inFlight.current.has(i) && !wanted.has(i)) { indexes.push(i); wanted.add(i); }
    }
    for (const index of indexes) inFlight.current.add(index);
    if (indexes.length) send({ v: 1, kind: 'request', transferId: record.offer.transferId, indexes });
  }
  async function finishReceived(record: StoredTransfer) {
    if (record.complete || record.verified.length !== record.offer.chunks || verifying.current) return;
    verifying.current = true; setStage('verifying');
    try {
      const valid = await verifyChunks(storedChunks(record.offer.transferId, record.offer.chunks), record.offer.hash);
      if (valid) { await setComplete(record.offer.transferId); const done = { ...record, complete: true }; storedRef.current = done; setStored(done); setStage('complete'); send({ v: 1, kind: 'complete', transferId: record.offer.transferId }); setNotice('SHA-256 verified. Your download is ready.'); }
      else { setStage('mismatch'); setError('Complete file hash mismatch. Delete corrupt chunks and retry.'); send({ v: 1, kind: 'error', transferId: record.offer.transferId, message: 'Complete file hash mismatch' }); }
    } finally { verifying.current = false; }
  }
  function sendOfferIfReady() {
    if (!confirmedLocal.current || !confirmedRemote.current || channel.current?.readyState !== 'open' || !file.current || !currentOffer.current || offeredOnChannel.current) return;
    offeredOnChannel.current = true;
    send(currentOffer.current);
    setStage('offered');
    setNotice('Waiting for the other person to accept the file.');
  }
  function connect(nextRole: 'host' | 'guest', code?: string) {
    connection.current?.stop();
    const peer = new PeerConnection(nextRole, code, {
      onSignal: (message: Signal) => {
        if (message.kind === 'joined') { setJoined(true); setError(''); }
        if (message.kind === 'peer-ready') { setPairCode(''); setPeerOnline(true); setLocalConfirmed(false); setRemoteConfirmed(false); confirmedLocal.current = false; confirmedRemote.current = false; setChannelOpen(false); offeredOnChannel.current = false; inFlight.current.clear(); acknowledged.current.clear(); setNotice('Compare the code on both screens before confirming.'); }
        if (message.kind === 'pair-confirm') { confirmedRemote.current = message.confirmed; setRemoteConfirmed(message.confirmed); queueMicrotask(sendOfferIfReady); }
        if (message.kind === 'peer-left') { setPeerOnline(false); setChannelOpen(false); setPairCode(''); setLocalConfirmed(false); setRemoteConfirmed(false); confirmedLocal.current = false; confirmedRemote.current = false; setNotice('Peer disconnected. Verified chunks are saved; reconnect to resume.'); if (!storedRef.current?.complete && (currentOffer.current || storedRef.current)) setStage('paused'); }
        if (message.kind === 'error') { setError(message.message); setJoined(false); }
      },
      onChannel: dc => {
        channel.current = dc; setChannelOpen(true); setError(''); offeredOnChannel.current = false;
        dc.onmessage = event => {
          if (typeof event.data === 'string') { try { void onControl.current(parseControl(event.data)).catch(e => setError(String(e.message || e))); } catch (e) { setError(String((e as Error).message)); } }
          else if (event.data instanceof ArrayBuffer) void onChunk.current(event.data).catch(e => setError(String(e.message || e)));
        };
        sendOfferIfReady();
      },
      onPairingCode: code => setPairCode(code),
      onError: message => setError(message),
      onDisconnect: () => { channel.current = null; setChannelOpen(false); setPairCode(''); setLocalConfirmed(false); setRemoteConfirmed(false); confirmedLocal.current = false; confirmedRemote.current = false; offeredOnChannel.current = false; inFlight.current.clear(); if (!storedRef.current?.complete && (currentOffer.current || storedRef.current)) setStage('paused'); }
    });
    connection.current = peer; peer.start();
  }
  useEffect(() => { if (role === 'host' && info?.host && !connection.current && compat.length === 0) connect('host'); }, [role, info, compat]);
  useEffect(() => () => connection.current?.stop(), []);

  onControl.current = async m => {
    if (!confirmedLocal.current || !confirmedRemote.current) return;
    if (m.kind === 'offer') {
      if (currentOffer.current || (storedRef.current && storedRef.current.offer.transferId !== m.transferId)) { send({ v: 1, kind: 'error', transferId: m.transferId, message: 'Only one transfer at a time is supported' }); return; }
      const existing = await getTransfer(m.transferId);
      if (existing && (existing.offer.hash !== m.hash || existing.offer.size !== m.size)) { send({ v: 1, kind: 'error', transferId: m.transferId, message: 'Transfer identity mismatch' }); return; }
      incomingRef.current = m; setIncoming(m); setOffer(m); setError('');
      if (existing?.accepted) {
        storedRef.current = existing; setStored(existing); reportProgress(storedBytes(existing)); setStage(existing.complete ? 'complete' : 'transferring');
        send({ v: 1, kind: 'accept', transferId: m.transferId, verifiedBytes: storedBytes(existing) });
        if (existing.complete) send({ v: 1, kind: 'complete', transferId: m.transferId }); else if (existing.offer.chunks === 0) await finishReceived(existing); else requestMissing(existing);
      } else { setStage('waiting'); setNotice('Review the file before accepting.'); }
      return;
    }
    const active = currentOffer.current || incomingRef.current || storedRef.current?.offer;
    if (!active || m.transferId !== active.transferId) return;
    if (m.kind === 'accept' && file.current && currentOffer.current) { reportProgress(Math.min(active.size, m.verifiedBytes || 0)); setStage('transferring'); setNotice('Sending requested chunks.'); }
    if (m.kind === 'reject') { setStage('rejected'); setNotice('The file was declined.'); }
    if (m.kind === 'request' && file.current && currentOffer.current && !paused.current) {
      for (const index of m.indexes) {
        if (index >= active.chunks || channel.current?.readyState !== 'open') continue;
        const bytes = await readChunk(file.current, index);
        await waitForBuffer(channel.current);
        channel.current.send(encodeChunk(active.transferId, index, hashBytes(bytes), bytes));
      }
    }
    if (m.kind === 'ack' && currentOffer.current && m.index < active.chunks && !acknowledged.current.has(m.index)) {
      acknowledged.current.add(m.index);
      reportProgress(Math.min(active.size, progressBytes.current + Math.min(active.chunkSize, active.size - m.index * active.chunkSize)));
    }
    if (m.kind === 'pause') { paused.current = true; setStage('paused'); setNotice('Transfer paused.'); }
    if (m.kind === 'resume') { paused.current = false; setStage('transferring'); if (storedRef.current) requestMissing(storedRef.current); }
    if (m.kind === 'complete') { setStage('complete'); reportProgress(active.size); setPending(null); setPendingState(null); setNotice('File verified and ready.'); }
    if (m.kind === 'error') { setError(m.message); if (m.message.includes('hash')) setStage('mismatch'); }
  };

  onChunk.current = async buffer => {
    if (!confirmedLocal.current || !confirmedRemote.current) return;
    const packet = decodeChunk(buffer); const record = storedRef.current;
    if (!record || !record.accepted || packet.transferId !== record.offer.transferId || paused.current) return;
    if (packet.index >= record.offer.chunks || record.verified.includes(packet.index)) return;
    const expected = Math.min(record.offer.chunkSize, record.offer.size - packet.index * record.offer.chunkSize);
    if (packet.bytes.length !== expected || hashBytes(packet.bytes) !== packet.hash) { inFlight.current.delete(packet.index); setError('A chunk failed verification. Retry the transfer.'); setStage('mismatch'); send({ v: 1, kind: 'error', transferId: record.offer.transferId, message: 'Chunk hash mismatch' }); return; }
    try {
      const updated = await storeVerifiedChunk(record.offer.transferId, packet.index, packet.hash, packet.bytes);
      storedRef.current = updated; setStored(updated); inFlight.current.delete(packet.index);
      reportProgress(storedBytes(updated));
      send({ v: 1, kind: 'ack', transferId: record.offer.transferId, index: packet.index });
      if (updated.verified.length === updated.offer.chunks) await finishReceived(updated); else requestMissing(updated);
    } catch (e) { paused.current = true; setStage('paused'); setError(`Could not save chunk. Browser storage may be full: ${String((e as Error).message)}`); send({ v: 1, kind: 'pause', transferId: record.offer.transferId }); }
  };

  async function chooseFile(selected?: File) {
    if (!selected) return;
    if (selected.size > MAX_FILE_SIZE) { setError('Files must be 250 MB or smaller.'); return; }
    setError(''); setStage('hashing'); setHashingFile({ name: selected.name, size: selected.size }); setNotice('Calculating SHA-256 so the receiver can verify the complete file.');
    try {
      const hash = await hashFile(selected, progress => setBytes(Math.round(selected.size * progress)));
      const old = getPending();
      if (old && !sameFile(old, { name: selected.name, size: selected.size, hash })) { setError('This is not the original file. Reselect the same file, or delete the old transfer data to start over.'); setStage('paused'); setHashingFile(null); return; }
      const transferId = old?.transferId || randomId();
      const next: Offer = { v: 1, kind: 'offer', transferId, name: safeName(selected.name), mime: selected.type || 'application/octet-stream', size: selected.size, hash, chunkSize: CHUNK_SIZE, chunks: countChunks(selected.size) };
      file.current = selected; currentOffer.current = next; setOffer(next); setIncoming(null); setBytes(0); acknowledged.current.clear();
      const meta = { transferId, name: selected.name, size: selected.size, mime: next.mime, hash }; setPending(meta); setPendingState(meta);
      setStage('idle'); setHashingFile(null); setNotice(paired ? 'Offering file to your peer.' : 'File ready. Confirm the pairing to offer it.'); sendOfferIfReady();
    } catch (e) { setError(`Could not read file: ${String((e as Error).message)}`); setStage('idle'); setHashingFile(null); }
  }
  async function accept() {
    const active = incomingRef.current; if (!active) return;
    const availability = await checkStorage(active.size);
    if (!availability.ok) { setError(availability.detail); return; }
    try { const record = await saveOffer(active, true); storedRef.current = record; setStored(record); setIncoming(null); setStage('transferring'); setError(''); send({ v: 1, kind: 'accept', transferId: active.transferId, verifiedBytes: storedBytes(record) }); if (record.offer.chunks === 0) await finishReceived(record); else requestMissing(record); }
    catch (e) { setError(`Cannot save transfer: ${String((e as Error).message)}`); }
  }
  function reject() { const active = incomingRef.current; if (!active) return; send({ v: 1, kind: 'reject', transferId: active.transferId }); setIncoming(null); setOffer(null); setStage('rejected'); setNotice('You declined this file.'); }
  function confirmPair() { confirmedLocal.current = true; setLocalConfirmed(true); connection.current?.confirm(); queueMicrotask(sendOfferIfReady); }
  function togglePause() {
    const active = currentOffer.current || storedRef.current?.offer; if (!active) return;
    paused.current = !paused.current;
    send({ v: 1, kind: paused.current ? 'pause' : 'resume', transferId: active.transferId });
    setStage(paused.current ? 'paused' : 'transferring');
    if (!paused.current && storedRef.current) requestMissing(storedRef.current);
  }
  async function retry() { const active = storedRef.current; if (!active) return; try { await resetChunks(active.offer.transferId); const fresh = await getTransfer(active.offer.transferId); if (!fresh) return; storedRef.current = fresh; setStored(fresh); inFlight.current.clear(); paused.current = false; reportProgress(0); setError(''); setStage('transferring'); send({ v: 1, kind: 'resume', transferId: active.offer.transferId }); requestMissing(fresh); } catch (e) { setError(`Could not retry: ${String((e as Error).message)}`); } }
  async function removeData() {
    const id = storedRef.current?.offer.transferId;
    try { if (id) await deleteTransfer(id); } catch (e) { setError(`Could not delete stored chunks: ${String((e as Error).message)}`); return; }
    storedRef.current = null; setStored(null); file.current = null; currentOffer.current = null; incomingRef.current = null; setOffer(null); setIncoming(null); setPending(null); setPendingState(null); setStage('idle'); setBytes(0); setError(''); setNotice('Transfer data deleted from this browser.');
  }
  async function download() { const active = storedRef.current; if (!active?.complete) return; try { const blob = await assembleFile(active.offer.transferId, active.offer.chunks, active.offer.mime); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = safeName(active.offer.name); link.click(); setTimeout(() => URL.revokeObjectURL(url), 60000); } catch (e) { setError(`Could not prepare download: ${String((e as Error).message)}`); } }
  const progress = offer ? Math.min(100, offer.size ? bytes / offer.size * 100 : stage === 'complete' ? 100 : 0) : 0;
  const online = peerOnline && channelOpen;
  const hostAddress = addressChoice || info?.addresses[0] || '';
  const shareUrl = info?.host && info.code && hostAddress ? `${hostAddress}/?room=${info.code}` : '';
  return <div className="app-shell">
    <div className="ambient ambient-a"/><div className="ambient ambient-b"/>
    <header className="topbar"><div className="brand"><div className="brand-mark"><Sparkles size={20}/></div><span>lantern<span className="brand-dot">.</span></span></div><div className="top-right"><span className="privacy-pill"><LockKeyhole size={13}/> APPROVAL FIRST</span><span className="local-pill"><span className="live-dot"/> SAME NETWORK ONLY</span></div></header>
    <main className="main"><section className="hero">
      <div className="hero-copy"><div className="eyebrow"><span className="eyebrow-line"/> SHARE NEARBY, NO CLOUD</div><h1>From your screen<br/>to <em>theirs.</em></h1><p>Move files between two computers on the same Wi-Fi or LAN. The host starts Lantern once; both people approve pairing. No account or internet needed.</p><div className="hero-tags"><span><ShieldCheck size={15}/> Both people approve</span><span><RotateCcw size={15}/> Resumes after a break</span><span><Fingerprint size={15}/> SHA-256 verified</span></div><div className="hero-footnote"><span className="live-dot"/> TWO PCS. ONE LAN. NO PAID SERVICES.</div></div>
      <div className="hero-visual" aria-hidden="true"><div className="visual-grid"/><div className="visual-orbit orbit-outer"/><div className="visual-orbit orbit-inner"/><div className="visual-beam"><i/><i/><i/></div><div className="visual-core"><div className="core-ring"><Send size={30}/></div></div><div className="device device-left"><div className="device-icon"><Monitor size={20}/></div><div><b>HOST PC</b><small>server running</small></div></div><div className="device device-right"><div className="device-icon"><Laptop size={20}/></div><div><b>SECOND PC</b><small>same network</small></div></div><div className="visual-status"><span className="live-dot"/> LOCAL CONNECTION <span className="visual-speed">•••</span></div><span className="visual-spark spark-one">✦</span><span className="visual-spark spark-two">✧</span></div>
    </section>
      <section className={`role-guide ${serverUnavailable ? 'role-error' : ''}`}>
        <div className="role-symbol">{serverUnavailable ? <WifiOff size={22}/> : info?.host ? <Wifi size={22}/> : <Link2 size={22}/>}</div>
        <div className="role-copy"><div className="role-kicker">{serverUnavailable ? 'SERVER NOT RUNNING' : info?.host ? 'THIS IS THE HOST PC' : 'THIS IS THE SECOND PC'}</div><strong>{serverUnavailable ? 'Start the Lantern server' : info?.host ? 'Share the local address below' : 'Join the host using its code'}</strong><p>{serverUnavailable ? 'Run node lantern.mjs from the release folder, then reload.' : info?.host ? 'Keep this page and its terminal open. The other PC must be on the same Wi-Fi or LAN.' : 'Open the LAN link from the host PC, enter its code, then compare the pairing code on both screens.'}</p></div>
        {info && <span className="role-chip">{info.host ? 'HOST PC' : 'SECOND PC'}</span>}
      </section>
      <div className="workspace">
        <section className="panel connect-panel"><div className="panel-header"><div className="section-icon violet"><Link2 size={20}/></div><div><div className="step-label">STEP 01</div><h2>Connect your computers</h2></div><span className="header-state">{online ? <><span className="status-dot green"/> Connected</> : peerOnline ? <><span className="status-dot amber"/> Connecting</> : <><span className="status-dot"/> Waiting</>}</span></div>
          {!info ? <div className="guest-layout"><strong>{serverUnavailable ? 'Server unavailable' : 'Checking the server…'}</strong><p className="hint">Run the local server first, then reload.</p></div> : info.host ?
            <div className="host-layout">
              <p className="host-instruction"><strong>1.</strong> Keep this tab open. <strong>2.</strong> Send this link to the second PC on your LAN:</p>
              {shareUrl ? <div className="address-box"><div><div className="input-label">INVITE LINK</div><strong>{shareUrl}</strong></div><button className="icon-button" title="Copy invite link" onClick={() => { void navigator.clipboard?.writeText(shareUrl).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); }); }}>{copied ? <Check size={17}/> : <Copy size={17}/>}</button></div> : <div className="alert"><WifiOff size={18}/><span>No LAN address was found. Connect this PC to Wi-Fi or Ethernet, then restart the server.</span></div>}
              {info.addresses.length > 1 && <div className="address-options"><label htmlFor="lan-address">If that link does not open, try another address:</label><select id="lan-address" value={hostAddress} onChange={e => setAddressChoice(e.target.value)}>{info.addresses.map(address => <option key={address} value={address}>{address}</option>)}</select></div>}
              <div className="room-block"><div><div className="input-label">3. THE SECOND PC ENTERS THIS CODE</div><div className="room-code">{info.code?.split('').join(' ')}</div></div><span className="expiry">Refreshes after 15 minutes if unused</span></div>
            </div> :
            <div className="guest-layout">
              <p className="host-instruction">The host PC must run Lantern first. Ask for the six-digit room code shown on its screen.</p>
              <div className="input-label">SIX-DIGIT ROOM CODE</div>
              <div className="join-row"><input aria-label="Room code" inputMode="numeric" maxLength={6} placeholder="123456" value={roomInput} onChange={e => setRoomInput(e.target.value.replace(/\D/g, ''))}/><button className="primary-button" disabled={roomInput.length !== 6 || joined || compat.length > 0} onClick={() => { try { localStorage.setItem(guestRoomKey, roomInput); } catch { /* Manual re-entry is still possible. */ } setRole('guest'); connect('guest', roomInput); }}>{joined ? 'Joined' : 'Join room'} <ArrowRight size={16}/></button></div>
              <p className="hint">If you meant to host on this PC, open localhost in its browser.</p>
            </div>}
          <div className="pairing"><div className="pairing-head"><div className="pair-icon"><Fingerprint size={19}/></div><div><strong>Verify your connection</strong><span>Check that both screens show the same pairing code.</span></div></div>{pairCode ? <div className="pair-row"><div className="pair-code">{pairCode.slice(0,3)} <span>·</span> {pairCode.slice(3)}</div><button className="confirm-button" disabled={localConfirmed} onClick={confirmPair}>{localConfirmed ? <><Check size={16}/> Confirmed</> : <>Codes match <ArrowRight size={16}/></>}</button></div> : <div className="pair-placeholder"><span className="pulse-ring"/> {peerOnline ? 'Establishing a direct connection…' : joined ? 'Waiting for the other PC…' : info?.host ? 'Waiting for the second PC to join…' : 'Enter the room code above…'}</div>}{pairCode && <div className="pair-foot"><span className={localConfirmed ? 'ok' : ''}>{localConfirmed ? <Check size={13}/> : <span className="tiny-circle"/>} You confirmed</span><span className={remoteConfirmed ? 'ok' : ''}>{remoteConfirmed ? <Check size={13}/> : <span className="tiny-circle"/>} Peer confirmed</span></div>}</div>
        </section>
        <section className="panel transfer-panel"><div className="panel-header"><div className="section-icon aqua"><FileUp size={20}/></div><div><div className="step-label">STEP 02</div><h2>Share a file</h2></div><span className="header-state">{paired ? 'Ready to share' : 'Pair first'}</span></div><p className="transfer-instruction">Either PC can send. To receive, wait for an offer here and choose Accept.</p>
          {incoming && stage === 'waiting' ? <div className="offer-card"><div className="file-graphic"><FileArchive size={27}/></div><div className="offer-content"><div className="input-label">INCOMING FILE</div><strong title={incoming.name}>{incoming.name}</strong><span>{incoming.mime || 'Unknown type'} · {formatBytes(incoming.size)}</span></div><div className="offer-actions"><button className="accept-button" onClick={() => void accept()}><Check size={16}/> Accept</button><button className="reject-button" onClick={reject}><X size={16}/> Reject</button></div></div> : offer ? <div className="active-transfer"><div className="file-row"><div className="file-graphic"><FileArchive size={26}/></div><div className="file-name"><strong title={offer.name}>{offer.name}</strong><span>{formatBytes(offer.size)} · {offer.mime}</span></div><div className={`stage-badge ${stage}`}>{stage === 'complete' ? <FileCheck2 size={14}/> : stage === 'paused' ? <Pause size={14}/> : <span className="status-dot green"/>}{stage === 'hashing' ? 'Checking' : stage === 'offered' ? 'Awaiting approval' : stage === 'mismatch' ? 'Hash mismatch' : stage}</div></div><div className="progress-header"><strong>{Math.round(progress)}%</strong><span>{formatBytes(bytes)} of {formatBytes(offer.size)}</span></div><div className="progress-track"><div style={{ width: `${progress}%` }}/></div><div className="transfer-stats"><span>{stage === 'verifying' ? 'Verifying SHA-256…' : stage === 'complete' ? 'SHA-256 verified' : `${formatBytes(speed)}/s`}</span><span>{stage === 'paused' ? 'Verified chunks saved' : stage === 'transferring' ? 'Direct peer connection' : notice}</span></div><div className="transfer-actions">{stored?.complete && <button className="primary-button" onClick={() => void download()}><ArrowDownToLine size={17}/> Download file</button>}{stage === 'mismatch' && stored && <button className="primary-button" onClick={() => void retry()}><RotateCcw size={16}/> Retry transfer</button>}{['transferring','paused'].includes(stage) && <button className="secondary-button" onClick={togglePause}>{stage === 'paused' ? <Play size={15}/> : <Pause size={15}/>} {stage === 'paused' ? 'Resume' : 'Pause'}</button>}<button className="text-button danger" onClick={() => void removeData()}><Trash2 size={15}/> Delete transfer data</button></div></div> : <label className={`drop-zone ${!paired ? 'not-ready' : ''}`}><input type="file" disabled={!paired || stage === 'hashing'} onChange={e => void chooseFile(e.target.files?.[0])}/><div className="upload-icon"><FileUp size={28}/></div><strong>{pending ? 'Reselect the same file to resume' : 'Choose a file to send'}</strong><span>{pending ? `${pending.name} · ${formatBytes(pending.size)}` : 'Click to browse your computer'}</span><small>UP TO 250 MB · ONE FILE AT A TIME</small></label>}
          <div className="transfer-note"><ShieldCheck size={17}/><span>File bytes travel directly between browsers. The local server only handles connection setup.</span></div>
        </section>
      </div>
      {stage === 'hashing' && hashingFile && <div className="working-note"><span className="pulse-ring"/> Checking {hashingFile.name} — {Math.round(hashingFile.size ? bytes / hashingFile.size * 100 : 100)}% hashed</div>}
      {pending && !offer && <button className="text-button danger pending-delete" onClick={() => void removeData()}><Trash2 size={15}/> Delete pending transfer data</button>}
      {(error || compat.length > 0 || storageWarning) && <div className="alert"><CircleHelp size={18}/><span>{compat.length ? `This browser is missing: ${compat.join(', ')}. Try a current desktop browser in a regular window.` : error || storageWarning}</span><button title="Dismiss" onClick={() => { setError(''); setStorageWarning(''); }}><X size={15}/></button></div>}
      <section className="how-it-works"><div className="mini-title">HOW IT WORKS <span/></div><div className="how-grid"><div><span className="how-number">01</span><Wifi size={21}/><strong>Same network</strong><p>Both PCs use the same Wi-Fi or LAN. Keep the host server running.</p></div><div><span className="how-number">02</span><ShieldCheck size={21}/><strong>Mutual approval</strong><p>Match the pairing code, then explicitly accept the incoming file.</p></div><div><span className="how-number">03</span><RotateCcw size={21}/><strong>Safe to resume</strong><p>Verified chunks stay in this browser. Reselect the original file if the sender refreshes.</p></div></div></section>
    </main><footer><span>✦ lantern share</span><span><WifiOff size={13}/> No internet or paid service needed</span><span>Clearing browser site data removes partial transfers. Storage limits may affect large files.</span></footer>
  </div>;
}
createRoot(document.getElementById('root')!).render(<App/>);
