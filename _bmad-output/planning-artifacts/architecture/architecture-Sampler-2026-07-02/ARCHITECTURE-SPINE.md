---
name: 'Sampler'
type: architecture-spine
purpose: build-substrate
altitude: feature
paradigm: 'Ports-and-Adapters boundary layers around a Flux-style unidirectional store'
scope: 'Sampler DJ controller sample-trigger desktop app — whole-project architecture (process split, MIDI mapping, audio engine, UI, persistence, packaging)'
status: final
created: '2026-07-02'
updated: '2026-07-02'
binds: []
sources: []
companions: []
---

# Architecture Spine — Sampler

## Design Paradigm

**Ports-and-Adapters at the two hardware boundaries (OS, MIDI device), feeding a Flux-style unidirectional store that every consumer reads from and only mutates through defined actions.**

- **Adapters** translate an external boundary into the app's own vocabulary and never leak the boundary's native shape past themselves.
  - OS adapter (main process) — `src/main/` — file dialogs, preset JSON read/write, permission bootstrap.
  - Device adapter (renderer) — `src/renderer/midi/` — `ControllerProfile` translates raw MIDI note/CC into logical events (`padPressed`, `channelVolumeChanged`, …); LED output is the reverse direction of the same adapter.
- **Core** — `src/renderer/store/` — one Zustand store, the single source of live application state. Every mutation is a named store action; nothing outside the store mutates its state directly.
- **Consumers** read the store and render/react to it; they never call an adapter or each other directly.
  - Audio engine — `src/renderer/audio/` — builds/updates the Web Audio graph from store state.
  - UI — `src/renderer/ui/` — React component tree rendering store state and dispatching store actions on user interaction.
- **Boundary contract** — `src/preload/` — the `contextBridge` surface is the only channel between main and renderer; it is adapter-shaped (typed request/response), never a raw Node passthrough.

Dependency direction (adapters → store → consumers; consumers never call adapters):

```mermaid
flowchart LR
    subgraph Main Process
        OS[OS Adapter\nfile dialogs, preset JSON I/O,\nMIDI permission bootstrap]
    end
    subgraph Renderer Process
        MIDI[Device Adapter\nControllerProfile\nMIDI in -> logical events\nLED state -> MIDI out]
        Store[(Core Store\nZustand — single state authority)]
        Audio[Audio Engine\nWeb Audio graph]
        UI[UI\nReact component tree]
    end
    Preload[[contextBridge preload\ntyped boundary contract]]

    OS <--> Preload
    Preload <--> Store
    MIDI -- dispatches actions --> Store
    UI -- dispatches actions --> Store
    Store -- state --> Audio
    Store -- state --> UI
    Store -- LED state --> MIDI
```

## Invariants & Rules

### AD-1 — Main process is OS-only; renderer owns MIDI/Audio/UI [ADOPTED]

- **Binds:** all
- **Prevents:** renderer code reaching into Node/`fs` directly; main process touching MIDI or Web Audio (neither is available outside a DOM context).
- **Rule:** main process code may only perform native OS operations (file dialogs, preset JSON read/write under `app.getPath('userData')/presets/*.json`, MIDI permission bootstrap) and must expose them to the renderer solely via `contextBridge` with `contextIsolation: true` and no `nodeIntegration` in the renderer. All MIDI, Web Audio, and UI logic lives in the renderer.
- **Amended 2026-10-19 (Epic 5, Soundcheck):** main process additionally owns **audio capture for measurement**, through a native Rust addon (`audio-input/`, napi-rs + cpal). This is an OS/hardware adapter like the filesystem one, not a breach of the paradigm: it translates raw microphone samples into the app's vocabulary (a 2 s level in dBFS, a take max) and only those results cross `contextBridge`, as named events landing in the store via store actions (AD-3). Playback, MIDI and UI stay in the renderer. The renderer may still open a microphone with `getUserMedia` for **playback** purposes only (mic to channel B, FR25); it never measures levels itself.

### AD-2 — ControllerProfile is the single source of truth for the MIDI map [ADOPTED]

- **Binds:** device adapter, audio engine, UI
- **Prevents:** the audio engine or UI reading raw MIDI note/CC numbers directly, or a second hand-rolled mapping table diverging from the real hardware map, or two builders each re-deriving a different note-to-function assignment for the 16 fixed pads on a deck from this spine's summary diagram alone.
- **Rule:** every raw MIDI message is parsed by `ControllerProfile` and converted to a logical event (`padPressed`, `padReleased`, `channelVolumeChanged`, `eqChanged`, `crossfaderChanged`, etc.) before it touches the store. `ControllerProfile`'s note/CC-to-function table is transcribed directly and exclusively from the shipped Mixxx preset (`Hercules DJ Control Instinct.midi.xml`) as a single literal data table — never re-derived from this spine's diagram, prose, or memory. Every physical pad also gets one stable logical `PadId` (see AD-9) assigned in that same table.

### AD-3 — Store is the single mutable-state authority (unidirectional flow) [ADOPTED]

- **Binds:** all
- **Prevents:** the device adapter and UI each keeping an independent copy of pad/mixer/preset state that can drift out of sync; audio engine or UI mutating state as a side effect of rendering; the audio-engine/store boundary being resolved two different incompatible ways by independent builders.
- **Rule:** live application state (pad assignments, playback/LED state, mixer values, active preset) lives in exactly one Zustand store. The device adapter and UI may only change state by calling a named store action. The audio engine may only read state to build/update the audio graph, with exactly one named exception: it calls a single defined action — `padPlaybackEnded(padId)` — from an `AudioBufferSourceNode.onended` (or equivalent stop) callback, since it is the only layer able to observe natural playback completion; this is the sole state the audio engine is permitted to write, and it never sets any other field. No other cross-consumer communication happens by direct calls — everything else propagates by both sides reacting to the same store change.

### AD-4 — Audio signal chain has one fixed node order and node-lifecycle rule per pad/channel [ADOPTED]

- **Binds:** audio engine
- **Prevents:** per-sample EQ (explicitly out of scope), inconsistent signal paths between pads, a pad bypassing channel EQ or the crossfader, and two builders independently choosing different node-recreation strategies for `toggle-play-stop`/`loop` modes (one keeping long-lived nodes with param automation, another rebuilding the graph on every change) that would diverge in behavior and audible-click risk.
- **Rule:** every pad's playback path is `AudioBufferSourceNode → pad gain (trim) → channel volume gain → 3×BiquadFilterNode (lowshelf/peaking/highshelf) → crossfader-derived gain → master limiter → master destination`, in that order, with no per-pad variation; EQ and crossfader gain exist only at the channel/master level. Node lifecycle: the gain and filter nodes (pad gain, channel volume gain, the 3 `BiquadFilterNode`s, crossfader gain, the single shared master-limiter `DynamicsCompressorNode`) are created once (per pad/channel, or once total for the master limiter) and persist for the app's lifetime, mutated via their `AudioParam`s (with short linear ramps, not instant jumps, to avoid clicks) as volume/EQ/crossfader/trim change. Only the `AudioBufferSourceNode` is ephemeral and mode-dependent: **one-shot-retrigger** keeps at most one active source node per pad — each press stops the pad's currently playing node (if any, detaching its `onended` first so the cut doesn't spuriously report completion) and starts a fresh one from position 0; no overlap, no concurrent instances (amended 2026-07-03, see below); **toggle-play-stop** creates one source node on toggle-on and explicitly `.stop()`s it on toggle-off or on `onended`; **loop** creates one source node with `loop = true` (`loopStart`/`loopEnd` spanning the buffer) on arm and explicitly `.stop()`s it on disarm. Every source node's `onended` dispatches `padPlaybackEnded` (AD-3) unless it was detached because the node was intentionally cut short by a same-pad retrigger/stop.
- **Amended 2026-07-03 (Story 1.7, empirically verified against real hardware):** the original rule allowed one-shot-retrigger to layer concurrent overlapping instances on repeated presses. Real-hardware testing showed this produces unwanted cacophony, not the intended "real sampler" feel — the user's actual intent for one-shot-retrigger is "each press restarts the sample from the beginning, cutting off whatever was already playing," i.e. no overlap ever. FR4/epics.md and this AD are corrected together; the store-side `playing` semantics (Story 1.7) are unaffected, only the audio engine's node-lifecycle policy changed.
- **Amended 2026-07-04 (real-hardware listening test, post-Epic-2):** two problems, both fixed together. (1) The per-channel EQ range was originally ±24dB (`EQ_RANGE_DB = 48`); both channels' crossfader-gain output connected straight to `ctx.destination` with no shared bus stage. Pushing EQ toward its boosted extreme (bass in particular) summed with the other channel at the destination and hard-clipped well before either knob reached its end — heard as harsh digital noise/loss of precision, not analog-style saturation. (2) Fix: EQ range reduced to ±12dB (`EQ_RANGE_DB = 24`, matching a typical DJ mixer's EQ range), and a single shared master `DynamicsCompressorNode` (threshold -6dB, ratio 12:1, fast attack/release) now sits between both channels' crossfader gain and `ctx.destination`, acting as a safety limiter against any remaining peak overshoot. This is a permanent addition to the fixed chain, not a one-off tweak — every future story routing audio to the destination goes through this same limiter, never around it.

### AD-5 — Samples decode once into a cached AudioBuffer, keyed by assignment [ADOPTED]

- **Binds:** audio engine
- **Prevents:** re-decoding a sample file on every pad hit (breaks the casual-use latency budget); duplicate independent decode caches.
- **Rule:** a sample is decoded via `decodeAudioData` exactly once, at assignment time, into a cache keyed by file path/asset id. Every subsequent trigger creates a new `AudioBufferSourceNode` from the cached `AudioBuffer` — never a fresh decode.

### AD-6 — Preset persistence is main-process-owned, store-shaped JSON [ADOPTED]

- **Binds:** OS adapter, store
- **Prevents:** the renderer writing preset files directly; a preset shape that doesn't round-trip through the store; a "preset save" story and a "preset load" story each drafting their own incompatible `Preset` type before the schema is settled.
- **Rule:** presets are JSON files under `app.getPath('userData')/presets/*.json`, written/read only by the main process via the `contextBridge` API. A preset's contents must be exactly the subset of store state needed to fully reconstruct pad mapping, playback modes, channel/gain settings, and EQ/volume defaults. The exact field shape is Deferred, but the shared `src/shared/types/preset.ts` `Preset` type is a **single blocking prerequisite**: it must be authored and landed once before either a save-preset or a load-preset story starts implementation — neither may define its own working shape in the interim.

### AD-7 — Main process must bootstrap MIDI permission at startup [ADOPTED]

- **Binds:** main process, device adapter
- **Prevents:** MIDI I/O (input triggers/faders, and LED note-on/off output) silently failing because Electron's default `file://` renderer origin doesn't auto-grant Web MIDI the way a browser origin would; a second, inconsistent permission workaround (e.g. standing up a local HTTP server just to get a grantable origin); a builder denying `midiSysex` on the (previously assumed, now falsified) theory that this hardware doesn't need it.
- **Rule:** main process registers **both** `session.setPermissionRequestHandler` and `session.setPermissionCheckHandler` (both are required — the request handler alone does not grant Web MIDI) to grant **both** `midi` and `midiSysex` for the app's own renderer before the renderer calls `navigator.requestMIDIAccess()`. This is part of main-process bootstrap, not renderer-side handling.
- **Amended 2026-10-19 (Epic 5):** the handlers also grant `media` (microphone), required by `getUserMedia` for the mic-to-channel-B path (FR25). Measurement capture does not need it (it is native, outside Chromium).
- **Amended 2026-07-03 (empirically verified against real hardware, Story 1.2):** the original rule denied `midiSysex`, reasoning that this hardware's plain note-on/off LED output doesn't need it. That reasoning about the *hardware* was correct but the *permission gate* assumption was wrong: on this Electron/Chromium version, `navigator.requestMIDIAccess()` called with no options (sysex defaults to `false`) still only ever triggers a `midiSysex` permission check — a plain `midi` check is never requested at all. Denying `midiSysex` breaks all MIDI I/O, not just sysex features. The app still never sends sysex messages; granting the permission is a platform gate requirement observed in practice, not a functional capability in use. If a future Electron/Chromium version restores a separate `midi`-only gate, this AD's rule (grant both, unconditionally) remains correct and requires no further change — it is a superset, not a narrower policy this would conflict with.

### AD-8 — Packaging targets Linux first via CI, never Wine cross-compilation [ADOPTED]

- **Binds:** build/release
- **Prevents:** relying on Wine-based Windows cross-builds from a Linux CI runner (fragile, unsupported by this project).
- **Rule:** `electron-builder` produces Linux (AppImage/deb) and Windows targets; the Windows build runs on a Windows CI runner (e.g. GitHub Actions `windows-latest`), never Wine. Ubuntu/Linux is the first-shipped target; Windows follows.
- **Amended 2026-10-19:** single developer, single user. CI is **not in effect**; builds and the quality gate run locally. The native addon is built per platform on that platform (`npm run build:audio`, needs a Rust toolchain), and its `.node` binary is unpacked from the asar archive. Revisit if the project gains contributors or users.

### AD-9 — Every physical pad has one stable logical `PadId`, used everywhere

- **Binds:** device adapter, store, audio engine, UI, persistence
- **Prevents:** the MIDI layer and the UI/store each inventing a different identifier shape for "which pad" (e.g. a compound `{bank, index}` object on one side vs. a flat integer on the other), which would satisfy AD-2/AD-3's action-based rules literally while still failing to integrate.
- **Rule:** `ControllerProfile`'s literal note/CC table (AD-2) assigns each of the 32 sample-trigger pads (corrected 2026-07-03 from an original count of 20 -- confirmed against real hardware, see .memlog.md) a single stable `PadId` (a string literal type, not a raw MIDI note number) at the point the table is authored. Every store action, store state field, audio-engine lookup, UI prop, and preset field that refers to "a pad" uses this exact `PadId` type from `src/shared/types/` — never a raw note number, a recomputed index, or a locally-invented identifier.

### AD-10 — LED has exactly 3 conditions, driven by one central blink scheduler [ADOPTED]

- **Binds:** device adapter, store
- **Prevents:** the old 4-state idle/armed/playing model (which this replaces); each pad's UI or audio-engine code independently starting its own `setInterval`/blink timer, which would produce inconsistent blink rates, leaked timers on rapid pad reassignment, or two different owners of "is this pad currently blinking."
- **Rule:** a pad's LED has exactly 3 conditions, derived purely from store state: **off** (no sample assigned), **on/steady** (sample assigned, not playing), **blinking** (sample currently playing — one-shot-retrigger while its buffer plays, toggle-play-stop while active, or loop while armed). Blinking is implemented by exactly one central LED-scheduler in the device adapter that watches store state and emits the alternating MIDI note on/off pairs at a fixed interval for every currently-playing pad — never by per-pad ad hoc timers elsewhere. The scheduler requires only standard `midi` permission (AD-7), since blinking is still plain note on/off, not sysex.

### AD-11 — Every story ships with automated test coverage, enforced by CI [ADOPTED]

- **Binds:** all
- **Prevents:** a story shipping without test coverage and silently regressing a previous story's behavior — the exact failure mode a solo/small-team codebase on a public repo is most exposed to without an enforced gate.
- **Rule:** unit tests (Vitest, co-located with the source they cover) are required for store actions, `ControllerProfile` mapping, and the audio-engine's node-lifecycle logic; Playwright end-to-end tests are required for user-facing flows that Vitest can't meaningfully cover (pad assignment via file browser, preset save/load round-trip). A GitHub Actions workflow runs lint + typecheck + the full test suite on every push and pull request; the packaging workflow (AD-8) does not run until this gate passes.
- **Amended 2026-10-19:** the test requirement stands; the enforcement mechanism changes. Without CI (AD-8 amendment), the gate is `npm run lint && npm run typecheck && npm test` (plus `cargo test` in `audio-input/` when Rust code changes), run locally before each commit.

### AD-12 — Level measurement is computed natively; only results cross the boundary [ADOPTED 2026-10-19]

- **Binds:** audio-input addon, main process, store, UI
- **Prevents:** sending raw samples or per-buffer callbacks over IPC (the WIP addon sent one IPC message and one UDP packet per audio buffer); a measurement whose result depends on when a UI timer ticks; silent device swaps invalidating a vote.
- **Rule:** the Rust addon owns the whole measurement: per-20 ms block energy, a 2 s ring of blocks, the take max evaluated after **every** block, and full-scale (clipping) detection. The cpal audio callback only does arithmetic on preallocated state and publishes through atomics; a separate reporter thread (which also owns the stream) emits one report every 0.5 s. Level = `10·log10(mean of squared samples over 2 s, all channels pooled)` in dBFS, floored at -120. Measurement capture is raw (no AGC/noise suppression/echo cancellation). On Linux the addon uses cpal's PulseAudio host (talking to PipeWire), so the device is shared with other clients and identified by its stable source name (`alsa_input.usb-…` = USB, anything else non-monitor = Internal). Ranking uses stored dBFS only; the 0–100 score is a display transform.

## Consistency Conventions

| Concern | Convention |
| --- | --- |
| Naming (entities, files, events) | Logical MIDI-derived events are past-tense verb phrases (`padPressed`, `channelVolumeChanged`); store actions are imperative (`assignSample`, `setChannelVolume`); one `ControllerProfile` constant per physical control, named after the control's function, not its raw note/CC number. |
| State & cross-cutting | All state mutation goes through named Zustand store actions — no ad hoc `set()` calls outside the store's own definition file. The audio engine and UI subscribe to store slices; neither calls the other or the device adapter directly. |
| Boundary contract | Every `contextBridge`-exposed function is typed on both sides (shared `src/shared/` types) and named as a verb (`readPreset`, `writePreset`, `showOpenSampleDialog`) — no generic `invoke(channel, ...args)` escape hatch exposed to renderer code. |
| Visual design tokens | Dark theme only; three accent colors as CSS custom properties / a shared token module: `--color-primary: #fb5607`, `--color-secondary: #3a86ff`, `--color-tertiary: #8338ec`. Established once (first UI-rendering story) and consumed everywhere else — no component defines its own one-off color. |
| Testing | Every unit of behavior added by a story (store action, audio-engine rule, UI flow) ships with a Vitest unit test or Playwright e2e test in the same story, per AD-11 — not deferred to a later "add tests" story. |

## Stack

<!-- Versions verified against current releases on 2026-07-02; majors pinned, patch drift expected and owned by the code once it exists. -->

| Name | Version |
| --- | --- |
| Electron | ^39.x [corrected 2026-07-02: this is what the official `create-electron` react-ts scaffold actually pins/installs, verified by running it — kept over npm's absolute-latest 43.0.0 since the scaffold encodes a tested-compatible pairing with electron-vite/@electron-toolkit] |
| TypeScript | ^5.9.x [corrected 2026-07-02: npm registry absolute latest is 6.0.3, but the scaffold pins 5.9.x — kept for the same reason] |
| React | 19.x |
| Zustand | 5.x |
| Vite / electron-vite | 7.x / 5.x (scaffold-pinned) |
| electron-builder | 26.x |
| Web MIDI API | native (Chromium, via Electron) |
| Web Audio API | native (Chromium, via Electron) |
| Vitest | 4.x |
| Playwright | 1.6x |
| GitHub Actions | CI runner (`ubuntu-24.04` pinned, not `ubuntu-latest`, for lint/typecheck/tests; `windows-latest` for the Windows package build per AD-8) |

## Structural Seed

```text
sampler/
  src/
    main/          # OS adapter: file dialogs, preset JSON I/O, MIDI permission bootstrap (AD-1, AD-6, AD-7)
    preload/        # contextBridge boundary contract (AD-1)
    renderer/
      midi/          # device adapter: ControllerProfile + raw MIDI -> logical event translation (AD-2)
      store/         # single Zustand store + actions (AD-3)
      audio/         # Web Audio graph builder/updater (AD-4, AD-5)
      ui/            # React component tree: PadGrid, Fader, EQKnob, FileBrowser, PresetManager
    shared/
      types/         # PadId (AD-9), Preset (AD-6), ControllerProfile map, logical event types -- shared across main/preload/renderer
```

ControllerProfile MIDI map (Hercules DJControl Instinct, ground truth from Mixxx's shipped preset):

```mermaid
flowchart TD
    subgraph Pads["32 sample-trigger pads (corrected 2026-07-03 from real hardware, see .memlog.md)"]
        direction LR
        A["Deck1 sampler x4\nnote 0x5-0x8\nchannel: fixed = 1"]
        B["Deck1 hotcue1/2 + loop x4\nnote 0x9-0x10\nchannel: fixed = 1"]
        G["Deck1 effect x4\nnote 0x1-0x4\nchannel: fixed = 1"]
        C["Deck2 hotcue1/2 + loop x4\nnote 0x23-0x2a\nchannel: fixed = 2"]
        H["Deck2 sampler x4\nnote 0x1f-0x22\nchannel: fixed = 2"]
        I["Deck2 effect x4\nnote 0x1b-0x1e\nchannel: fixed = 2"]
    end
    subgraph Mixer
        D["Ch1 volume: CC 0x36\nCh2 volume: CC 0x3b"]
        E["Ch1 EQ hi/mid/lo: CC 0x37-39\nCh2 EQ hi/mid/lo: CC 0x3c-3e"]
        F["Crossfader: CC 0x3a"]
    end
    LED["LED out: note-on/off per pad\n(on/off only, no color)"]
    Pads --> LED
```

Core entities (names + relationships only — field shapes are Deferred):

```mermaid
erDiagram
    PRESET ||--o{ PAD_ASSIGNMENT : contains
    PRESET ||--o{ CHANNEL_SETTINGS : contains
    PAD_ASSIGNMENT }o--|| SAMPLE_FILE : references
    CHANNEL_SETTINGS ||--|| CHANNEL : configures
```

## Deferred

- **Exact preset JSON schema** (field names/types within `PAD_ASSIGNMENT`, `CHANNEL_SETTINGS`) — only its required contents are locked (AD-6). Revisit in detailed spec before persistence code is written.
- **Auto-update and code signing** for packaged builds — not yet scoped; out of the locked functional requirements.
- **Error/crash logging and diagnostics** (operational envelope) — no logging framework, crash-report path, or error-surface convention is chosen yet. Left open because casual-use tolerance makes this low-stakes short-term, but a whole dimension should not stay silent past the epics stage — revisit before or during the first user-facing error-handling story (e.g. missing-sample handling, above).
