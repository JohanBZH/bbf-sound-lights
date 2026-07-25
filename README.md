# BBF Sound & Lights

A DJ sample-trigger desktop app for the Hercules DJControl Instinct controller. Two independent decks, each with mode-switchable pad banks (Sampler / Loop / Hotcue / Effect) plus a live playlist queue per channel, mixed through a shared channel/EQ/crossfader chain.

## Stack

Electron + React + TypeScript + Zustand, built with electron-vite and Tailwind CSS. Packaged
with electron-builder. Tests with Vitest (unit) and Playwright (e2e).

## Development

```bash
npm install
npm run dev
```

Other useful commands:

```bash
npm test          # unit tests (Vitest)
npm run typecheck
npm run lint
```

## Building an executable

```bash
npm run build:linux   # AppImage + .deb, output in dist/
npm run build:win     # NSIS installer
npm run build:mac     # dmg
```

On Linux, install the `.deb` with:

```bash
sudo dpkg -i dist/sampler_<version>_amd64.deb
```

or run the `.AppImage` directly (already executable, no install needed).
