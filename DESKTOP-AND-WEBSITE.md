# Desktop app and download website

## What people will do

The host installs Lantern Share and opens it like a normal desktop app. The app starts its local Node server on a free port and opens the existing file-sharing screen. It shows a LAN invite link and six-digit room code. The second PC opens that link in a browser and clicks **Join room**. Both compare and approve the pairing code. Either PC can then send; the receiver must accept the offer. No internet is needed for file transfer, and only the host installs software.

The host app must remain open. Both PCs must stay on the same Wi-Fi or wired LAN. Guest Wi-Fi isolation, firewall rules, or a network that blocks direct WebRTC may prevent connection. Verified chunks remain in the receiving browser's IndexedDB, subject to storage limits.

## Build an installer yourself

Install Node.js 22 or newer on the build computer. From the repository root:

```sh
npm ci
npm run desktop:mac    # on macOS: DMG and ZIP for this Mac's architecture
npm run desktop:win    # on Windows: installer and portable EXE
npm run desktop:linux  # on Linux: AppImage
```

The installers appear in `desktop-dist/`. `npm run desktop:dev` launches the desktop shell against a freshly built site, for development. The older `release/` folder remains a terminal-based fallback. This checkout also has portable Windows and Linux ZIPs made from Electron's unpacked application bundles. Extract the whole ZIP and run `win-unpacked/Lantern Share.exe` on Windows or `linux-unpacked/lantern-share` on Linux; keep all extracted files together.

To make a self-contained static website with the installers you built:

```sh
npm run website:prepare
```

This copies available DMG, EXE, AppImage, and portable ZIP files into `website/downloads/` and updates `website/downloads.js`. Upload the **entire `website/` directory** to a static web host that permits files this large. The current folder contains four working local download targets and is over 500 MB. The page also works when `website/index.html` is opened directly from disk. For hosts with upload limits, use the GitHub Release workflow below; its website links to release assets instead of bundling the large files.

## Easy public website with GitHub Pages

1. Create a GitHub repository for this source and push it. The generated installers and 100 MB demo binary are excluded from Git by `.gitignore`.
2. In the repository settings, enable **Pages** with **GitHub Actions** as the build source.
3. Push a version tag, for example `git tag v1.0.0` followed by `git push origin v1.0.0`.
4. The release workflow builds macOS (Apple Silicon and Intel), Windows, and Linux installers and attaches them to a GitHub Release. The separate Pages workflow runs from `main` after the release, creates download links, and deploys the website. Its **deploy** job shows the URL, normally `https://OWNER.github.io/REPOSITORY/`.

The static website is in [`website/`](website/). It has no backend and does not relay files. GitHub is used only to distribute installers and host the marketing page; actual transfers remain on the LAN. If you prefer another website host, run `RELEASE_BASE_URL=https://github.com/OWNER/REPOSITORY/releases/latest/download npm run website:prepare` after collecting the installer files in `desktop-dist/`, then deploy `website/`.

## Signing and trust

The current local macOS DMG is **unsigned and not notarized**. macOS may block a normal double-click; a user may need to open it through the operating system's security controls. Windows may show an unknown-publisher warning for an unsigned EXE. For a polished public release without those warnings, configure Apple Developer ID signing and notarization, and Windows code signing in the CI workflow. Those credentials and certificates are not included here. Do not claim the unsigned installers are verified by the operating system.

## What was verified here

Both macOS DMGs were built; the Apple Silicon app was launched and its server served `/` and `/api/session` with HTTP 200. Portable Windows and Linux ZIPs were assembled from packaged application bundles and their archive contents were checked, but they cannot be run on this Mac. Native Windows and Linux installer builds failed here because the required platform tools cannot run on macOS; the release workflow uses Windows and Linux runners for those targets. The Vite/TypeScript production build and 12 automated tests passed. A real two-PC test of each installed or extracted app with internet disabled remains necessary.
