# BBF Sound & Lights

Version 0.2.0

A DJ sample-trigger desktop app for the Hercules DJControl Instinct controller. Two independent decks, each with mode-switchable pad banks (Sampler / Loop / Hotcue / Effect) plus a live playlist queue per channel, mixed through a shared channel/EQ/crossfader chain.
Evolutions are set as a global animation tool for small live events.

## What it does

- Decks and pads: playlists with notes per track, short samples on pads, drag and drop between
  decks and onto pads. Tracks are streamed from disk, so a track of several hours costs no more
  memory than a short one.
- Audience screen: a second window for another display, with three modes. "Choix" lets the
  public pick between options by making noise, "Cible" asks it to hold its volume inside a
  target band, "Ambiance" shows an image or a short video.
- Secret vote on the web (`polling-app/`): spectators vote from their phone, the admin pushes
  the questions, the MC reads the result. It is a separate service, described below.

## Stack

Electron + React + TypeScript + Zustand, built with electron-vite and Tailwind CSS. Packaged
with electron-builder. Tests with Vitest (unit) and Playwright (e2e).
Rust integration through napi-rs.
The web vote is a Go service with SQLite, shipped as a Docker image.

## Prerequisite

npm / rust

go and docker, for the web vote only

The soundcheck level meter is a native Rust addon (`audio-input/`, napi-rs + cpal). Build it once,
and again after any change under `audio-input/src`:

```bash
npm run build:audio
cd audio-input && cargo test   # DSP unit tests
```

Without the binary the app still runs; the meter just reports itself unavailable.

## Development

```bash
npm install
npm run dev
```

Other useful commands:

```bash
npm test          # unit tests (Vitest)
npm run test:e2e  # end to end (Playwright), opens the app window on the screen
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
sudo apt install ./dist/bbf-sound-lights_<version>_amd64.deb
```

or run the `.AppImage` directly (already executable, no install needed).

## Versioning

The version lives in `package.json`, which sets the artifact names, the package version and
what the app reports at runtime. Set it before building:

```bash
npm version 0.2.0 --no-git-tag-version   # or: patch, minor, major
npm run build:linux
```

On Linux, `deploy.sh` does the version change, the build and the install in one step:

```bash
./deploy.sh                    # rebuild and reinstall the current version
./deploy.sh --version 0.2.0    # set the version, build, install
./deploy.sh --version patch    # bump 0.2.0 to 0.2.1, build, install
```

Both change `package.json` and `package-lock.json` without committing, so commit the bump
yourself, and change the version line at the top of this file with it.

The web vote does not follow this number: an image of the service carries the commit it was
built from.

Installing a `.deb` updates any older version in place, including the old `sampler` package,
which is removed. A lower version than the installed one is refused. User data is kept, but
the app reads it from `~/.config/bbf-sound-lights`, not from the old `~/.config/sampler`.

## Web vote

A small web service in `polling-app/`, independent from the desktop app. It runs on a server
and is reached by the phones over the internet.

```bash
cd polling-app
go test ./...
go run ./cmd/server admin YOURNAME   # create the admin account, asks for a password
go run ./cmd/server                  # http://localhost:8080, /admin and /mc
```

Deployment (Docker image, Cloudflare Tunnel, copies of the database) is in
`polling-app/deploy/README.md`. The reasons behind the design are in
`_bmad-output/planning-artifacts/spec-web-vote.md`, and three diagrams of it in
`docs/web-vote-diagrams/`.
