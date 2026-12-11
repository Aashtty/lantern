# Verification report — 2026-12-10

## Desktop and download website

- Built the macOS Apple Silicon `.dmg` and `.zip` with Electron. The DMG is in `desktop-dist/` and is unsigned.
- Launched both the development desktop entry point and the packaged `.app`. Each started the local server on a free port and served `/` with HTTP 200; `/api/session` returned the host code and LAN address.
- Prepared the static download website. Its home page, manifest, and macOS DMG link all served with HTTP 200 locally. Visual browser preview was unavailable in this environment.
- Built both macOS DMGs and portable Windows/Linux ZIPs. The Windows and Linux application bundles were packaged, but could not be executed on this Mac. Native Windows NSIS and Linux AppImage builds failed here when their platform-specific build tools could not run; the GitHub workflow uses matching Windows and Linux runners.
- GitHub release publishing, GitHub Pages deployment, and a real two-PC installed-app transfer have not yet been run here. This folder has no Git repository or public hosting destination, so no public URL exists yet.
- After the download-page fix, `downloads.js` embeds four local targets. The page, script, both macOS DMGs, Windows ZIP, and Linux ZIP each returned HTTP 200 from a local static server. `npm run build` and all 12 tests passed again on 2026-12-11.

## Offline LAN edition

The app is back to one local server and a direct WebRTC file channel, with no STUN, TURN, public deployment, or paid service. The server automatically creates an expiring six-digit room code. The host opens localhost; the second PC opens the printed LAN address. Both approve the pairing code before transfer. The current build and all 12 automated tests pass.

- Production build and standalone packaging: passed (`npm run build`). The package is `release/`, with bundled Node server, static site, and `demo/100mb.bin`.
- Automated tests: 12 passed across 6 files (`npm test`). These cover versioned protocol and bounded packets, pairing code derivation, transfer state transitions and rejection, reselected-file identity, SHA-256 matching and corruption, IndexedDB interruption and missing-chunk resume, insufficient storage, wrong room code, host tab closure, and host server shutdown. The signaling test needed local socket permission in this sandbox.
- Standalone server smoke test: `node release/lantern.mjs` started and served `/` with HTTP 200 and `/api/session` with a host room code and LAN address.
- 100 MB local interruption simulation: 50,003,968 bytes before interruption, 49,996,032 bytes after resume, zero verified chunks retransmitted, and matching complete SHA-256. Details are in `demo/record.json`.

**Still to validate on hardware:** a real two-PC transfer with internet disabled, browser UI appearance and interactions, and network reconnection behavior across actual LAN adapters and browser versions. The available browser preview host was unavailable in this environment, so the UI could not be visually inspected here. Follow `DEMO.md` on two PCs and record the observed bytes and SHA-256.
