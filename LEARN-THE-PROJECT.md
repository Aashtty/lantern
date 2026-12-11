# Lantern Share: a beginner's guide to how it works

This guide starts with the basics and then follows one file from selection to download. You do **not** need to understand WebRTC before reading it. By the end, you should be able to run the project, explain its architecture, describe why transfers resume, and be honest about its limits.

## 1. The project in one paragraph

Lantern Share moves a file between **two computers on the same local network**. One computer runs a small Node.js server and opens the site; the other opens that computer's LAN address. The server helps the two browsers find and connect to each other. After both people approve pairing, the file travels **directly between the browsers** over a WebRTC data channel. The receiving browser saves verified pieces in IndexedDB. If the connection breaks, it asks only for pieces it has not saved. It offers a download only after the complete file's SHA-256 hash matches the hash in the original file offer.

The host computer and the sender are **different roles**. The host runs the server; **either computer can send a file** after pairing.

## 2. The foundations

### What is a local network (LAN)?

A LAN is the network inside a home, office, or lab. Computers connected to the same router often have addresses like `192.168.1.48`. Those addresses normally work inside that LAN; they are not cloud addresses. This app needs the two PCs to reach each other on the LAN. The internet can be disabled while the LAN remains working.

**`localhost` means “this computer.”** If the host opens `http://localhost:4173`, it reaches the server on the host. If the second PC opens that same `localhost` URL, it looks for a server on the **second PC**, so it fails. The second PC must open the host's LAN address, such as `http://192.168.1.48:4173`.

The number after `:` is a **port**. Think of an IP address as a building and a port as a particular door in that building. The Node server uses port `4173` by default.

### What does the browser download when it opens the site?

The Node server sends an HTML page, JavaScript, and CSS. The JavaScript is the React app. It runs **in each person's browser**. React renders the screens and updates them when state changes: joined, paired, file offered, transferring, paused, complete, and so on. TypeScript checks the source code while building; the browser receives JavaScript, not TypeScript.

Vite builds the React code into static files in `dist/`. The packaged `release/` folder contains those static files and a bundled server. It can run without npm or internet on the host once Node.js is installed.

### Why are there both WebSocket and WebRTC?

They have different jobs:

| Technology | Connection | Job in this app | File bytes? |
| --- | --- | --- | --- |
| HTTP | Browser ↔ Node server | Load the website and `/api/session` | No |
| WebSocket | Each browser ↔ Node server | Join the room, exchange WebRTC setup information, relay pairing confirmation | No |
| WebRTC data channel | Browser ↔ browser | Send file offers, requests, acknowledgments, and chunks | **Yes** |

The WebSocket is called the **signaling connection**. The browsers need a way to exchange setup information before a direct connection exists. The Node server relays this setup information; it does not receive or store the file.

WebRTC uses **ICE candidates** to discover possible network paths. The browsers exchange an **offer** and **answer** containing connection details called SDP, then exchange ICE candidates. In this app, `iceServers: []` means there is **no cloud STUN or TURN service**. That keeps it offline, but some LANs block direct peer connections.

### What is IndexedDB?

IndexedDB is a database built into the browser. The receiver uses it for two kinds of records:

- A **manifest**: file name, size, complete hash, chunk size, accepted state, verified chunk indexes and hashes, and whether the file is complete.
- The **actual received chunks**, keyed by transfer ID and chunk index.

The sender's browser uses `localStorage` only for a small pending-transfer identity record. It does **not** store the whole outgoing file. After a sender refresh, the browser no longer has permission to read the old `File` object, so the sender must select the file again.

Browser storage is local to that browser and website origin. Clearing site data removes partial transfers. Private browsing and browser quotas can limit or remove this storage.

### What is a hash?

A SHA-256 hash is a fixed-length fingerprint calculated from bytes. Change even one byte and the hash will usually change. It is useful for checking that a received file matches what was offered.

This project checks hashes at **two levels**:

1. Each chunk carries a SHA-256 hash. The receiver checks the chunk before saving it.
2. After all chunks are saved, the receiver hashes the **complete file** and compares it with the hash in the offer. Only then does it mark the transfer complete and show Download.

This is an **integrity check**, not a malware scan or proof that the sender is trustworthy. A malicious sender can offer a malicious file and its matching hash. Users should still choose whom they pair with and what they accept.

## 3. The whole architecture

```mermaid
flowchart LR
    H[Host browser<br/>React UI] -->|HTTP + signaling WebSocket| S[Node server<br/>on host PC]
    G[Guest browser<br/>React UI] -->|HTTP + signaling WebSocket| S
    H <-->|WebRTC data channel<br/>file chunks| G
    H --> HF[Hash selected file]
    G --> DB[IndexedDB<br/>manifest + chunks]
    DB --> VF[Verify complete hash]
```

The host and guest labels describe **how they connect to the website**. Once paired, either side can become the file sender.

### Where to find the code

| File | Main responsibility |
| --- | --- |
| [`server/index.mjs`](server/index.mjs) | Serve the built site; create and expire the room code; admit one host and one guest; relay signaling; detect dead sockets. |
| [`src/main.tsx`](src/main.tsx) | React screens, user actions, transfer orchestration, progress and errors. |
| [`src/connection.ts`](src/connection.ts) | WebSocket signaling, WebRTC offer/answer and ICE, data channel connection and reconnection. |
| [`src/pairing.ts`](src/pairing.ts) | Derive the human-readable pairing code from the two WebRTC certificate fingerprints. |
| [`src/protocol.ts`](src/protocol.ts) | Versioned message types, validation, chunk packet encoding and decoding, limits. |
| [`src/state.ts`](src/state.ts) | Transfer states and calculations for missing chunks and verified bytes. |
| [`src/storage.ts`](src/storage.ts) | IndexedDB manifest and chunk reads/writes, storage checks, deletion. |
| [`src/hash.ts`](src/hash.ts) | Incremental SHA-256 for files, chunks and final verification. |
| [`src/styles.css`](src/styles.css) | Layout, colors, animation and responsive behavior. |
| [`scripts/package.mjs`](scripts/package.mjs) | Make the standalone `release/` folder. |

## 4. Follow a real transfer, step by step

### Step A: Start and join

The host runs `node lantern.mjs` from `release/`, or `npm start` from a built source checkout. The server listens on port `4173` and prints a localhost URL, one or more LAN URLs, and a six-digit room code. It also provides `/api/session`: when called over loopback from the host, it returns the room code and LAN addresses; when called from the second PC, it does not reveal the room code.

The guest opens a printed LAN URL and enters the room code. The room allows **one host and one guest**. The code is generated with cryptographic randomness, expires after 15 minutes if unused, and wrong attempts are rate limited.

### Step B: Build a direct connection and confirm pairing

Both browsers connect to `/signal` using WebSocket. The host creates a WebRTC offer; the guest returns an answer; both exchange ICE candidates through the server. When the data channel connects, the two browsers can communicate directly.

Each browser looks at the WebRTC certificate fingerprints in its local and remote SDP and calculates the same six-digit pairing code from them. Both people compare the displayed codes and confirm. If a new peer connection is made after a break, approvals reset and a new comparison is required. File messages are ignored until **both** confirmations exist.

The room code gets a person into the room. The pairing code helps the two people check that their browsers negotiated the same WebRTC connection. Because the website itself is served over local HTTP rather than authenticated HTTPS, this is intended for a **trusted LAN**; it is not a full defense against an active attacker who can change the website code in transit.

### Step C: Select and offer a file

The sender uses the browser's file picker. This grants the app access to **only the chosen file**; the peer cannot browse directories or request arbitrary files. The app rejects files larger than `250,000,000` bytes. It reads the file in small pieces to calculate the complete SHA-256 without loading all 250 MB into one JavaScript buffer.

It then sends an `offer` over WebRTC. An offer includes the file's display name, MIME type, size, SHA-256 hash, chunk size, count, and stable transfer ID. The receiver sees the name, type and size and chooses **Accept** or **Reject**. Before acceptance, the receiver checks whether browser storage appears sufficient. An estimate is not a guarantee, so quota errors are also handled during writes.

### Step D: Send chunks with backpressure

The receiver divides the file into indexes: `0, 1, 2, ...`. Each chunk is at most **32,768 bytes (32 KiB)**. The receiver requests up to **12 missing indexes at a time**. The sender reads only the requested slices from the selected file and sends binary packets over the data channel.

A packet contains a protocol version, chunk index, transfer ID, chunk hash, and the chunk's bytes. The receiver checks the ID, index, expected length and hash. It writes the bytes and the updated manifest in **one IndexedDB transaction**, then sends an acknowledgment. An acknowledgment therefore means “saved and verified,” not merely “arrived in memory.”

The sender checks `RTCDataChannel.bufferedAmount`. If too much data is queued (about **512 KiB**), it waits for the buffer to fall before sending more. This is **backpressure**: the fast side slows down rather than piling up unlimited data in memory.

### Step E: Finish safely

When the receiver has every chunk, it reads them in index order and calculates the complete SHA-256. If the result matches the hash from the offer, IndexedDB records `complete: true`, the sender is notified, and the receiver gets a Download button. If it does not match, the UI reports a hash mismatch and offers retry. A corrupt file is **not shown as complete**.

The Download action assembles the stored chunks into a browser `Blob` and starts a normal browser download. The filename is sanitized as a download name; it is never used as a server filesystem path.

## 5. Why resume works

Imagine a file with 10 chunks. Before disconnection, the receiver has verified and saved indexes `0, 1, 2, 3, 4, 5`. Its manifest says those indexes are safe. After reconnection:

```text
Stored on receiver:   0 1 2 3 4 5
Receiver requests:                6 7 8 9
Sender sends:                     6 7 8 9
```

The **transfer ID stays the same**, so the receiver finds the old manifest. It asks for indexes missing from that manifest. Chunks that were saved but whose acknowledgments got lost are still in IndexedDB and are **not requested again**. The sender may show progress based on the receiver's persisted byte count after acceptance.

If the **receiver refreshes**, IndexedDB still contains the manifest and chunks. If the **sender refreshes**, `localStorage` remembers the outgoing transfer ID, name, size and complete hash, but the browser has lost the selected `File` object. The sender must reselect the same file; the app recalculates its hash and checks name, size and hash before reusing the old ID. Selecting a different file is rejected.

Resuming still needs the two browsers to reconnect, display a new pairing code, and obtain both approvals. If the host server stops, signaling and the website stop too; restart it before reconnecting.

## 6. The message protocol without jargon

The app uses **version 1** messages. Versioning lets a future app reject messages it does not understand instead of guessing. The transfer ID connects every message to the correct file.

| Message | Plain-English meaning |
| --- | --- |
| `join`, `joined` | “I want to enter this room” and “You are in.” |
| `peer-ready`, `signal` | “Start WebRTC setup” and “Here is offer/answer/ICE data.” |
| `pair-confirm` | “The human on this PC confirmed the code.” |
| `offer` | “I selected this particular file.” |
| `accept`, `reject` | “I agree to receive it” or “I decline.” |
| `request` | “Send these missing chunk indexes.” |
| Binary chunk packet | “Here are bytes for one requested index.” |
| `ack` | “I verified and saved that chunk.” |
| `pause`, `resume` | “Stop sending for now” and “Continue.” |
| `complete` | “The whole file hash matched.” |
| `error` | “Something failed; show a clear status.” |

Control JSON is limited to **16 KiB**. Chunk packets are bounded, and the parser checks types and ranges. See [`PROTOCOL.md`](PROTOCOL.md) for the exact fields and binary layout.

## 7. Run it yourself

### Easiest: packaged version on two PCs

1. Install Node.js **20 or newer** on the host PC. Copy the entire [`release/`](release/) folder onto it.
2. Open a terminal **inside that folder**. On Windows PowerShell run `node .\lantern.mjs`. On macOS or Linux run `node lantern.mjs`.
3. On the host PC, open the printed `http://localhost:4173` URL. Keep the terminal running.
4. On the second PC, open the printed `http://<host-LAN-IP>:4173` URL. Enter the room code shown on the host. Both PCs must remain on the same LAN.
5. Compare the pairing codes, confirm on both PCs, then choose a file on whichever PC will send. The other PC accepts it.

If the OS asks about a firewall, allow the Node server on the **private/local network**. If several LAN addresses are printed, use the one reachable from the second PC.

### Develop from source

Run `npm install` once on a development machine with npm access. Then `npm run dev` starts **both** the Node server and Vite. The host uses `http://localhost:5173`. The second PC uses the Node server's printed **port 4173** LAN URL. Vite is limited to the host's loopback address; the guest uses the built page and may need to refresh after source edits.

To make a fresh offline package, run `npm run build`. To serve a built source checkout without Vite, run `npm start`. Do not run Vite alone: `/api/session` will fail if the signaling server is absent.

## 8. Tests: what they prove and what they do not

Run `npm test` from the source folder. The current suite covers protocol validation and packet bounds, pairing-code derivation, transfer-state transitions, complete hash checks, wrong file re-selection, IndexedDB chunk persistence and resume, insufficient storage, wrong room codes, and host shutdown signaling. The build is checked with `npm run build`.

The included [`demo/100mb.bin`](demo/100mb.bin) is exactly **100,000,000 bytes**. The local simulation recorded **50,003,968 bytes before interruption**, **49,996,032 bytes after resume**, **zero previously verified chunks retransmitted**, and a matching final SHA-256. See [`demo/record.json`](demo/record.json). That simulation and the automated tests **do not replace a real two-PC WebRTC test** with internet disabled. The [demo guide](DEMO.md) gives that manual checklist.

## 9. Common problems and how to reason about them

| Symptom | Likely cause | What to check |
| --- | --- | --- |
| Vite logs `/api/session` `ECONNREFUSED` | Vite started without Node server | Use `npm run dev`, which starts both, or use `npm run build` and `npm start`. |
| Second PC cannot open `localhost` | `localhost` refers to the second PC itself | Use the host's printed LAN IP and port `4173`. |
| Second PC cannot open LAN URL | Firewall, wrong IP, different network, guest Wi-Fi isolation | Confirm same LAN, choose the correct printed IP, allow local/private network access. |
| Wrong room code | Code mistyped or expired | Read the current host screen; unused codes refresh after 15 minutes. |
| Pairing code does not appear | WebRTC setup cannot complete | Check both pages and firewall/network isolation; this offline version has no TURN relay. |
| Pairing code differs | Connections are not the same | Do not approve; restart the connection and compare again. |
| Transfer pauses after a break | Peer or signaling connection dropped | Restore LAN and host server, then compare and confirm the new pairing code. |
| Sender refreshed and cannot resume | Browser lost access to original `File` object | Reselect the **same** file. |
| Storage error | Browser quota or private-mode restriction | Free browser storage or use a regular window, then retry. |
| Hash mismatch | Data differs from offered hash | Use Retry; the app does not offer a corrupt file as complete. |

## 10. Limits and security decisions you should state clearly

- This first version supports **two PCs, one transfer at a time, and files up to 250 MB**.
- Both PCs must remain on the **same LAN**; the host server must keep running. No cloud account or relay is used.
- Anyone able to reach the host's LAN address can reach the pairing screen. The room code, matching pairing code, and **approval on both PCs** are therefore important.
- File bytes use the WebRTC data channel. The signaling server relays setup and pairing confirmation, not file contents.
- The local website and signaling endpoint use HTTP/WebSocket rather than authenticated HTTPS/WSS. Use a trusted LAN; do not describe the system as secure against every active LAN attacker.
- Browser storage is quota-limited and may be temporary. Clearing site data removes partial transfers.
- Hash matching proves the downloaded bytes match the **offered hash**. It does not prove the sender is honest or that a file is safe to run.
- Some networks block direct WebRTC paths. Without TURN, this app cannot bridge those networks.

## 11. A 90-second explanation you can give someone else

> Lantern Share is an offline LAN file-sharing app for two PCs. The host runs a local Node server that serves the React website and relays WebRTC connection setup over WebSocket. The file itself is sent directly between browsers using a WebRTC data channel. Both users compare and approve a pairing code derived from the WebRTC certificates, and the receiver explicitly accepts each file. The sender splits the selected file into 32 KiB chunks. The receiver verifies and stores each chunk in IndexedDB, then acknowledges it. If the connection breaks, its stored manifest tells it exactly which chunks are missing, so it requests only those after reconnecting. Finally, it verifies the complete SHA-256 before showing Download. The limits are two PCs, one transfer, 250 MB, same LAN, and browser storage availability.

## 12. Questions an interviewer might ask

**Why not send the file through the Node server?** The requirement is direct local transfer and privacy. The server only coordinates connection setup, while the WebRTC channel carries the bytes. This also avoids writing user files to the host filesystem.

**Why is WebSocket still needed?** The browsers need a signaling path to exchange the WebRTC offer, answer and ICE candidates before a direct channel exists.

**Why both chunk hashes and a whole-file hash?** Chunk hashes catch bad pieces before they are stored. The final hash ensures that the complete file, in order, matches the offered content. Only the final check permits completion.

**What exactly makes resume reliable?** The receiver commits a chunk and its verified index together in IndexedDB, and acknowledges only afterward. On reconnect it requests indexes absent from that persisted manifest.

**Why must the sender reselect after refreshing?** Browsers do not let a page silently regain access to a previously chosen local file. Reselection is a browser privacy boundary. Name, size and SHA-256 are checked before resuming under the same transfer ID.

**What does backpressure solve?** It prevents the sender from filling the data channel's outgoing buffer faster than the receiver or network can drain it, which would waste memory or stall the tab.

**What would you improve next?** Perform and record real two-PC browser tests, add stronger authenticated HTTPS for hostile LANs, improve cross-browser coverage, and add multi-file queues only after the one-file flow is proven reliable.

## 13. Mini glossary

| Term | Meaning |
| --- | --- |
| LAN | Local area network connecting nearby devices. |
| IP address | Network address of a device, such as `192.168.1.48`. |
| Port | Number identifying a service on a device, such as `4173`. |
| `localhost` | The device currently opening the URL. |
| HTTP | Request/response protocol used to load the site. |
| WebSocket | Persistent browser-to-server connection used here for signaling. |
| WebRTC | Browser technology used here to make a direct data channel. |
| SDP | Connection description carried in a WebRTC offer or answer. |
| ICE candidate | A possible network path for a WebRTC connection. |
| Data channel | Browser-to-browser channel that carries transfer messages and file bytes. |
| IndexedDB | Browser database used by the receiver to retain chunks. |
| Manifest | Saved record describing a transfer and which chunks are verified. |
| Chunk | One bounded piece of a file. |
| Backpressure | Slowing the sender when its outgoing buffer is too full. |
| SHA-256 | Hash algorithm used for byte-integrity checks. |
| Transfer ID | Stable identifier linking messages and stored chunks to one file transfer. |
