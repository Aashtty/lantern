# Lantern Share

Free, browser-based file sharing for **two PCs on the same Wi-Fi or LAN**. No internet, cloud account, subscription, STUN, or TURN service is required. One PC runs the included Node server. Both people open the local website, compare a pairing code, and approve each file. Verified chunks survive an interruption so the transfer can resume.

## Easiest way: desktop host

Download and install **Lantern Share** on one PC, then open it. The app starts the local server and shows the LAN invite link and room code. The second PC opens that link in a current desktop browser, clicks **Join room**, compares the pairing code, and can send or receive immediately after both people approve. Only the host installs the app. Keep it open while sharing. Both PCs must remain on the same Wi-Fi or LAN.

The ready-to-upload [download website](website/) has real links to macOS DMGs and portable Windows/Linux ZIPs in `website/downloads/`. The Windows ZIP runs by extracting it and opening `win-unpacked/Lantern Share.exe`; on Linux, extract the ZIP and run `linux-unpacked/lantern-share`. Native Windows and Linux installers require builds on those operating systems. A GitHub Actions workflow in [`.github/workflows/release.yml`](.github/workflows/release.yml) builds them, publishes a release, and deploys the website when you push a `v*` tag. See [DESKTOP-AND-WEBSITE.md](DESKTOP-AND-WEBSITE.md) for setup and signing limitations.

## Terminal version (still available)

Install **Node.js 20 or newer** on the host PC. Run `npm run build` from source to generate `release/`, copy that entire folder to the host PC, open a terminal inside it, and run **one command**:

| Host OS | Command |
| --- | --- |
| Windows PowerShell | `node .\lantern.mjs` |
| macOS or Linux | `node lantern.mjs` |

The terminal prints a **Host PC** URL (`http://localhost:4173`), a **Second PC** LAN URL (for example, `http://192.168.1.48:4173`), and a six-digit room code.

1. Open the localhost URL **on the host PC**. Keep the terminal and page open.
2. On the second PC, open the printed LAN URL. Both PCs must remain on the **same network**. The host page shows an invite link you can copy; it prefills the code on the second PC.
3. Compare the pairing code on both screens and confirm on **both**.
4. Either PC can choose a file to send. The other PC reviews its name, type and size and chooses Accept or Reject.

If the second PC cannot open the LAN URL, check that both PCs are on the same Wi-Fi/LAN, choose another printed LAN address if present, and allow Node through the host firewall on the **private/local network**. Guest Wi-Fi isolation can block connections. Do not enter `localhost` on the second PC; that points to the second PC itself.

## Develop and test

From source, run `npm install` once, then `npm run dev`. This starts **both** the Node server and Vite. Open `http://localhost:5173` on the host. The second PC uses the Node server's printed LAN URL on port `4173` and refreshes after source edits. Running Vite by itself causes `/api/session` proxy errors because the Node server is required.

Run `npm run build` to rebuild `release/`, and `npm test` for automated tests. The 100 MB demo file is in `release/demo/100mb.bin`; see [DEMO.md](DEMO.md) for a two-minute walkthrough. [LEARN-THE-PROJECT.md](LEARN-THE-PROJECT.md) explains the architecture from beginner level.

## How it works

```mermaid
flowchart LR
  A[Host browser] <-->|Local WebSocket signaling| S[Node server on host PC]
  B[Second browser] <-->|Local WebSocket signaling| S
  A <-->|Direct WebRTC file channel| B
  B --> D[IndexedDB verified chunks]
```

The sender hashes the chosen file and splits it into 32 KiB chunks. The receiver checks browser storage, requests missing chunks, verifies and saves each one in IndexedDB, and acknowledges only after saving. After reconnection, it requests only missing indexes. If the sender refreshed, they must reselect the same file. Download appears only after the **complete SHA-256** matches. The first version supports two PCs, one transfer at a time, and files up to **250 MB**. Browser storage limits and private browsing can affect large or resumed transfers; clearing site data removes partial transfers.

The host server only serves the site and relays connection setup. File bytes travel over the WebRTC data channel; no cloud relay is configured. Anyone who can reach the host's LAN address can open the pairing screen, so both users must approve the matching pairing code. Use a trusted LAN; the local website uses HTTP rather than authenticated HTTPS.

See [PROTOCOL.md](PROTOCOL.md) for exact messages and [TEST-REPORT.md](TEST-REPORT.md) for verification results.
