# Lantern protocol v1

All control messages are JSON with `v: 1`, `kind`, and (for transfer messages) a stable 32-character hex `transferId`. Control messages are capped at 16 KiB. The server WebSocket `/signal` has a 16 KiB payload limit and relays connection setup only. The server creates one unpredictable six-digit room code at startup. `GET /api/session` reveals the code and LAN addresses only to a browser connecting through the host PC's loopback address. An unused room code expires and rotates after 15 minutes. The host joins from loopback; the second PC joins with the code. There are no STUN or TURN servers in this LAN edition.

## Signaling messages (WebSocket)

| Kind | Direction | Data |
| --- | --- | --- |
| `join` | browser → server | `role: host\|guest`; guest sends room `code` |
| `joined` | server → browser | assigned `role` |
| `peer-ready` | server → both | start WebRTC negotiation |
| `signal` | browser ↔ server ↔ browser | `signalType: offer\|answer\|ice`, SDP or ICE `data` |
| `pair-confirm` | browser ↔ server ↔ browser | `confirmed: boolean` |
| `peer-left` | server → browser | peer disconnected |
| `error` | server → browser | bounded `message` |

Each browser extracts the SHA-256 DTLS certificate fingerprint from its local and remote SDP, sorts the pair, hashes them, and displays a six-digit code. The users compare and both confirm. The server never chooses the displayed code. A new peer connection creates a new code and resets approvals.

## Transfer controls (WebRTC data channel)

| Kind | Fields | Meaning |
| --- | --- | --- |
| `offer` | `name`, `mime`, `size`, `hash`, `chunkSize`, `chunks` | Sender offers the chosen file. `hash` is complete-file SHA-256. |
| `accept` | optional `verifiedBytes` | Receiver explicitly accepts; on reconnect reports persisted progress. |
| `reject` | none | Receiver declines. |
| `request` | `indexes` (up to 12) | Receiver asks for missing chunks only. |
| `ack` | `index` | Receiver persisted and verified a chunk. |
| `pause` / `resume` | none | Flow control and reconnect. |
| `complete` | none | Receiver verified the complete SHA-256. |
| `error` | bounded `message` | Invalid chunk, hash mismatch, storage failure, etc. |

Chunks are **32,768 bytes maximum**. The binary packet is `version` (1 byte), `index` (4-byte big-endian), `transferId` (16 raw bytes), `chunk SHA-256` (32 raw bytes), then payload. Its maximum size is 32,821 bytes. The receiver checks the transfer ID, index, exact expected length, and per-chunk digest before an IndexedDB transaction stores the chunk and updated manifest. It acknowledges only after commit. The sender transmits only requested indexes and waits while `RTCDataChannel.bufferedAmount` is high.

The receiver manifest stores the offer's size, complete hash, chunk size, count, verified indexes, per-chunk hashes, acceptance, and completion. On reconnect it reads the manifest and requests only missing indexes. After all chunks exist, it streams them through SHA-256 and marks complete only on a match. A failed final hash never exposes Download; retry clears the corrupt chunks and requests them again. Filenames are display strings, sanitized for download, and never treated as filesystem paths.
