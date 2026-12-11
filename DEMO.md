# Two-minute offline LAN demo

Use two PCs on the **same Wi-Fi or LAN**, with internet access disabled. Install Node.js 20 or newer on the host. In the packaged `release/` folder, run `node lantern.mjs` (Windows PowerShell: `node .\lantern.mjs`). The sample `demo/100mb.bin` is exactly 100,000,000 bytes.

1. Open the printed **Host PC** localhost URL on PC A. Open the printed **Second PC** LAN URL on PC B. Enter the six-digit room code on PC B, or use the invite link shown on PC A.
2. Compare the pairing codes and confirm on both screens. PC A selects the demo file; PC B sees its name, type and size, then explicitly accepts.
3. At roughly half progress, disconnect PC B. Record its verified bytes, reconnect, and confirm the new pairing code. If PC A refreshed, reselect the same file.
4. Watch progress resume from stored bytes, wait for full SHA-256 verification, then download. The demo file's SHA-256 is `cf09a3c440b499c8f951fbfa84ee9f6d2e96340977ea2b61b700a7daff79c59b`.
5. Show rejection, wrong room code, wrong reselected file, Delete transfer data, and server shutdown.

## Local simulation record

`demo/record.json` records a **local interrupted-transfer simulation**, not a real two-PC WebRTC run: 50,003,968 bytes before interruption; 49,996,032 after resume; zero previously verified chunks retransmitted; matching full SHA-256. `tests/resume.integration.test.ts` separately tests the protocol packet and IndexedDB resume behavior.

## Real-PC test record

The automated suite cannot substitute for a live two-PC test. Record browser and OS versions, LAN address used, bytes verified before interruption, bytes sent after resume, and downloaded SHA-256. Repeat with rejection, wrong room code, wrong reselected file, insufficient storage, hash mismatch, and host shutdown. Keep both PCs on the same LAN and the host server running; a network that blocks direct peer connections may prevent WebRTC setup.
