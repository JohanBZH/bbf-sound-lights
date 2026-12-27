---
stepsCompleted: [1, 2, 3, 4]
requirementsConfirmed: true
starterTemplate: "electron-vite (create-electron scaffold) + official react-ts template"
inputDocuments: ["_bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/ARCHITECTURE-SPINE.md", "_bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/.memlog.md"]
---

# Sampler - Epic Breakdown

## Overview

This document provides the complete epic and story breakdown for Sampler, a DJ-controller sample-trigger desktop app for the Hercules DJControl Instinct. No formal PRD.md exists for this project; functional and non-functional requirements below are extracted directly from the finalized architecture spine and its memlog, per user direction (prior-session decisions, not re-derived here). No UX design contract exists either.

## Requirements Inventory

### Functional Requirements

FR1: User can assign an audio sample file (WAV, MP3, FLAC, or OGG) to any of the 32 sample-trigger pads via drag-and-drop or click-to-assign, using an integrated filesystem browser. (Corrected 2026-07-03 from an original count of 20: real-hardware testing found each deck's numbered 1-4 pad group is mode-switchable across not just Hotcue/Loop but also Sample and Effect modes, and — contradicting the original "4 dedicated Sampler pads, not tied to either deck" assumption — each deck has its OWN independent set of 4 sample pads and 4 effect pads, not a single shared bank. Per deck: 4 sampler + 4 loop + 4 hotcue + 4 effect = 16 pads × 2 decks = 32 total.)
FR2: Each pad has an editable display name, shown in the on-screen UI.
FR3: Each pad is assigned to its own deck's channel (deck 1 → channel 1, deck 2 → channel 2) — fixed, not user-configurable. (Corrected 2026-07-03: the original "4 dedicated Sampler pads have a per-pad configurable channel assignment" no longer applies now that sampler pads are confirmed deck-specific like every other pad, not a shared/channel-agnostic bank.)
FR4: Each pad has a configurable playback mode: one-shot-retrigger (each press stops any instance already playing on that pad and starts a fresh one from the beginning — no overlap, a single press plays the sample once through to completion; corrected 2026-07-03, real-hardware testing showed the original "overlapping instances" reading produced unwanted cacophony on repeated presses, not the intended "real sampler" feel), toggle-play-stop (press to play, press again to stop; every play always starts from the beginning, since the underlying Web Audio node can't pause/resume — there is no separate "restart" behavior to add), or loop (press to arm continuous playback, press again to stop).
FR5: Each pad has a configurable gain trim, applied before the channel mixer stage.
FR6: Each pad has an LED state reflected on the physical controller: off (no sample assigned), on/steady (sample assigned, not playing), or blinking (currently playing) — driven by the pad's live store state via a single central blink scheduler, never a per-pad timer.
FR7: Pressing a physical pad triggers or stops sample playback according to its configured playback mode.
FR8: Each channel (1 and 2) has an independently controllable volume, driven by its physical fader (CC 0x36 / 0x3b).
FR9: Each channel has an independently controllable 3-band EQ (low/mid/high), driven by its physical EQ knobs (CC 0x37-39 / 0x3c-3e); EQ is channel-level only, never per-sample.
FR10: The physical crossfader (CC 0x3a) controls the relative balance between channel 1 and channel 2 output.
FR11: The on-screen UI visually replicates the physical Hercules DJControl Instinct layout (pad grid, faders, EQ knobs, crossfader).
FR12: Pads show their assigned sample name and live playback/LED state in the on-screen UI.
FR13: The UI includes an integrated filesystem browser for locating and assigning sample files to pads.
FR14: User can save the current full configuration — all pad mappings, playback modes, channel/gain settings, and EQ/volume defaults — as a named preset.
FR15: User can load a previously saved named preset, restoring all pad mappings, playback modes, and mixer settings.
FR16: User can manage multiple named presets (create, list, delete).
FR17: The app detects and connects to a Hercules DJControl Instinct controller over MIDI, and reflects connect/disconnect state.

### NonFunctional Requirements

NFR1: Platform support — Ubuntu (Linux) is the first-shipped target; a Windows-compatible packaged build follows.
NFR2: Latency tolerance is casual-use grade, not pro-audio-grade — no ASIO or specialized low-latency audio driver requirement.
NFR3: Supported sample formats are limited to WAV, MP3, FLAC, and OGG (all natively decodable by Electron's bundled Chromium).
NFR4: MIDI I/O uses the Web MIDI API exclusively — MIDI in for pad/fader/EQ/crossfader input, MIDI out for LED control — with no separate native MIDI binding.
NFR5: Renderer process runs with `contextIsolation: true` and no direct Node integration; all native OS access (file dialogs, preset file I/O) is mediated through a typed `contextBridge` API exposed from the main process.
NFR6: Every story ships with automated test coverage (Vitest unit tests / Playwright e2e for user-facing flows), enforced by a GitHub Actions CI workflow that runs lint, typecheck, and the full test suite on every push and pull request to the public repo; the packaging workflow does not run until this gate passes.

### Additional Requirements

- **Shell (re-confirmed):** Electron, not Tauri — Tauri's Linux webview (WebKitGTK) lacks native Web MIDI support and would need a third-party Rust plugin, an unacceptable risk to the core MIDI feature on the first-shipped platform (Ubuntu). React is the UI library either way; it was never a competing choice with the shell.
- **Stack (locked):** Electron 42.x + TypeScript 5.x; React 19.x for UI; Zustand 5.x as the single shared state store; Web MIDI API and Web Audio API as the only MIDI/audio primitives (no third-party MIDI or audio-decode libraries); Vitest 4.x + Playwright 1.6x for testing, GitHub Actions for CI.
- **Process split (locked):** main process owns native OS access only (file dialogs, preset JSON read/write under `app.getPath('userData')/presets/*.json`) and must register **both** `session.setPermissionRequestHandler` and `session.setPermissionCheckHandler` to grant **both** `midi` and `midiSysex` permission at startup (corrected 2026-07-03: this Electron/Chromium version gates all Web MIDI access behind the `midiSysex` check regardless of actual sysex use — see AD-7). Renderer owns all UI, MIDI, and Web Audio.
- **ControllerProfile (locked):** a single typed module is the sole source of truth for the Hercules DJControl Instinct MIDI map, transcribed directly and literally from the shipped Mixxx preset (`Hercules DJ Control Instinct.midi.xml`) — never re-derived from a diagram or from memory. It assigns every pad a stable logical `PadId` used everywhere downstream (store, audio engine, UI, presets) instead of raw MIDI note numbers.
- **Audio engine (locked):** fixed per-pad/channel signal chain — `AudioBufferSourceNode → pad gain (trim) → channel volume gain → 3×BiquadFilterNode (EQ, ±12dB range, corrected 2026-07-04 from an original ±24dB that caused clipping) → crossfader-derived gain (constant-power taper) → shared master limiter (DynamicsCompressorNode, added 2026-07-04) → master destination` — with mode-specific `AudioBufferSourceNode` lifecycle (single node per pad for one-shot-retrigger, stopped-then-replaced by a fresh node on every press — no overlap; corrected 2026-07-03, see FR4 — single node created-on-play/stopped-on-stop, always restarting from 0, for toggle-play-stop; created-on-arm/stopped-on-disarm for loop). Samples are decoded once into a cached `AudioBuffer` on assignment, never re-decoded per trigger. The audio engine is store-read-only with exactly one write exception: it dispatches a `padPlaybackEnded(padId)` store action when a source node's playback ends naturally, to drive the off/on/blinking LED model.
- **LED model (locked, AD-10):** 3 conditions only — off (no sample), on/steady (loaded, idle), blinking (playing) — driven by one central blink scheduler in the device adapter watching store state, never per-pad timers. Requires only standard `midi` permission, not sysex.
- **State (locked):** exactly one Zustand store is the live-state authority; the MIDI layer and UI mutate it only via named actions, never each other directly.
- **Preset persistence (locked):** a shared `Preset` type (in `src/shared/types/preset.ts`) must be authored and landed once, as a blocking prerequisite, before either a preset-save or a preset-load story begins implementation — the two may not each invent their own shape. On load, a preset referencing a missing/moved sample file surfaces one user-visible alert listing the missing file(s), loads everything else normally, and leaves the affected pad(s) unassigned (LED off).
- **Testing & CI (locked, AD-11, NFR6):** Vitest unit tests + Playwright e2e tests, required per story; GitHub Actions runs lint/typecheck/tests on every push/PR; packaging (Epic 4) depends on this gate passing.
- **Design tokens (locked, lightweight, not a full UX pass):** dark theme only; `--color-primary: #fb5607`, `--color-secondary: #3a86ff`, `--color-tertiary: #8338ec`, established once as shared CSS custom properties in the first UI-rendering story.
- **Packaging (locked):** `electron-builder`, producing Linux (AppImage/deb) and Windows targets; the Windows build runs on a Windows CI runner (e.g. GitHub Actions `windows-latest`), never a Wine cross-build.
- **Starter template (decided in this step, not by the spine):** `electron-vite` scaffolded via `npm create @quick-start/electron@latest` with the official `react-ts` template — pre-wires the main/preload/renderer split the spine's AD-1 already requires. Web-verified current and actively maintained as of 2026-07-02. Correction (verified 2026-07-02): this minimal official template does **not** bundle Vitest/Playwright — those are added explicitly as part of Story 1.1, not inherited from the template. Epic 1 / Story 1 is the scaffold-adoption story.
- **Deferred by the architecture spine (still open, not blockers):** exact preset JSON field shapes beyond what FR14 locks; error/crash logging and diagnostics approach; auto-update and code signing.

### UX Design Requirements

No UX design contract exists for this project — none extracted.

### FR Coverage Map

FR1: Epic 1 - Assign a sample file to a pad via drag-and-drop or click-to-assign
FR2: Epic 1 - Editable pad display name
FR3: Epic 1 - Per-pad channel assignment (fixed to each pad's own deck)
FR4: Epic 1 - Per-pad playback mode (one-shot-retrigger / toggle-play-stop / loop)
FR5: Epic 1 - Per-pad gain trim
FR6: Epic 1 - Pad LED state (idle/armed/playing) reflected on hardware
FR7: Epic 1 - Physical pad press triggers/stops playback per mode
FR8: Epic 2 - Per-channel volume via physical fader
FR9: Epic 2 - Per-channel 3-band EQ via physical knobs
FR10: Epic 2 - Crossfader channel balance
FR11: Epic 1 - On-screen UI replicates physical controller layout
FR12: Epic 1 - Pads show assigned sample name + live state in UI
FR13: Epic 1 - Integrated filesystem browser for sample assignment
FR14: Epic 3 - Save current configuration as a named preset
FR15: Epic 3 - Load a saved preset
FR16: Epic 3 - Manage multiple named presets
FR17: Epic 1 - Detect/connect to the Hercules DJControl Instinct over MIDI

NFR1 (platform support): Epic 4
NFR2 (casual latency), NFR3 (sample formats), NFR4 (Web MIDI-only I/O), NFR5 (process security isolation): cross-cutting, threaded into acceptance criteria across Epics 1-4 rather than owned by a single epic.

## Epic List

### Epic 1: Sample Pad Triggering
Users can scaffold the app, assign samples to any of the 32 physical pads (name, channel, playback mode, gain trim), see them in an on-screen replica of the controller with an integrated file browser, and trigger playback from the hardware with LED feedback.
**FRs covered:** FR1, FR2, FR3, FR4, FR5, FR6, FR7, FR11, FR12, FR13, FR17

### Epic 2: Channel Mixing
Users get live physical control of per-channel volume, 3-band EQ, and crossfader balance over the mixer nodes wired into Epic 1's audio graph.
**FRs covered:** FR8, FR9, FR10

### Epic 3: Preset Management
Users can save, load, and manage multiple named presets capturing everything built in Epics 1-2.
**FRs covered:** FR14, FR15, FR16

### Epic 4: Packaged Desktop Distribution
Users can install and run Sampler as a native app on Ubuntu (AppImage/deb), with a Windows build following, without needing a dev environment.
**FRs covered:** none directly; delivers NFR1 and AD-8 (packaging strategy).

### Epic 5: Soundcheck (Applause Meter)
The host measures crowd reactions with a native level meter, runs votes of N takes ranked by the loudest 2 s energy average, keeps the results, and can talk through channel B. Added 2026-10-19.
**FRs covered:** FR18-FR27, NFR7, NFR8

## Epic 1: Sample Pad Triggering

Users can scaffold the app, assign samples to any of the 32 physical pads (name, channel, playback mode, gain trim), see them in an on-screen replica of the controller with an integrated file browser, and trigger playback from the hardware with LED feedback.

### Story 1.1: Project Scaffold

As a developer,
I want the project scaffolded with the `electron-vite` react-ts starter and the main/preload/renderer process split the architecture requires,
So that every later story has a working Electron + TypeScript + React app, with the AD-1 process boundary already in place, to build on.

**Acceptance Criteria:**

**Given** a clean checkout,
**When** the scaffold is generated via `create-electron` (react-ts template) and adapted to the spine's source tree (`src/main/`, `src/preload/`, `src/renderer/`, `src/shared/`),
**Then** the app builds and launches in dev mode showing a blank renderer window.
**And** the main process has `contextIsolation: true` and no `nodeIntegration` in the renderer (AD-1), verified by the renderer having no direct access to Node/`fs` globals.
**And** an empty typed `contextBridge` API is exposed from `src/preload/` with at least one round-trip call working end-to-end (e.g. an `app:getVersion` call), proving the boundary contract works before any real feature uses it.
**Given** the scaffold does not include test tooling by default (the minimal official template has none),
**When** Vitest and Playwright are added explicitly (`npm install -D vitest @vitest/ui`, `npm init playwright@latest`) and wired into `package.json` scripts (`test`, `test:e2e`),
**Then** a trivial passing smoke test exists for each (one Vitest unit test, one Playwright test that launches the packaged-for-test app and asserts the window opens) — proving both harnesses actually run before any real feature adds coverage on top.
**Given** the scaffold and test tooling are pushed to the public GitHub repo,
**When** a GitHub Actions workflow is added at `.github/workflows/ci.yml`,
**Then** it runs on every push and pull request: install deps, lint, typecheck, `vitest run`, and `playwright test`, and the workflow fails the check if any step fails.

### Story 1.2: MIDI Controller Detection & Connection

As a user,
I want the app to detect and connect to my Hercules DJControl Instinct over MIDI,
So that I know the app is ready to receive input from my hardware. (FR17)

**Acceptance Criteria:**

**Given** the app is running and a Hercules DJControl Instinct is connected via USB,
**When** the renderer calls `navigator.requestMIDIAccess()`,
**Then** the main process's permission handlers (AD-7: both `midi` and `midiSysex` granted) let it resolve without a visible OS-level prompt blocking the app.
**And** the app matches the connected MIDI input/output device by name to the Hercules DJControl Instinct and shows a "Connected" status in the UI.
**Given** no matching device is connected,
**When** the app starts or the device is unplugged,
**Then** the UI shows a "Not Connected" status instead of silently failing.
**And** the app never sends sysex messages regardless of the permission being granted (AD-7 — LED output on this hardware is plain note on/off; the `midiSysex` grant is a platform gate requirement, not a used capability).

### Story 1.3: ControllerProfile MIDI Map

As a user,
I want every physical pad press to be recognized by the app as a distinct, correctly-identified pad,
So that the app can react to the right pad. (supports FR6, FR7, FR17)

**Acceptance Criteria:**

**Given** the ControllerProfile module is authored by transcribing the note/CC table directly from the shipped Mixxx preset (`Hercules DJ Control Instinct.midi.xml`), per AD-2,
**When** any of the 4 Sampler pads (notes 0x5-0x8), the 8 deck-1 pads (notes 0x9-0x10), or the 8 deck-2 pads (notes 0x23-0x2a) sends a note-on message,
**Then** ControllerProfile emits a `padPressed` logical event carrying that pad's stable `PadId` (AD-9) — never the raw note number — to any subscriber.
**And** a note-off on the same note emits a corresponding `padReleased` event with the same `PadId`.
**Given** a CC message arrives on 0x36/0x3b (volume), 0x37-39/0x3c-3e (EQ), or 0x3a (crossfader),
**Then** ControllerProfile emits the corresponding logical event (`channelVolumeChanged`, `eqChanged`, `crossfaderChanged`) — these events are emitted starting this story but are not consumed until Epic 2.
**And** the `PadId` and logical event types live in `src/shared/types/` (AD-9) so later stories can import them without redefining the shape.

### Story 1.4: Pad Grid UI Replica

As a user,
I want an on-screen replica of my controller's pad layout, showing each pad's name and live state,
So that I can see the app's status without looking away from the screen. (FR11, FR12)

**Acceptance Criteria:**

**Given** the app is running,
**When** the UI's design tokens are established (per AD-10's convention row),
**Then** the app renders in a dark theme using `--color-primary: #fb5607`, `--color-secondary: #3a86ff`, and `--color-tertiary: #8338ec` as shared CSS custom properties, consumed by `PadGrid` and every UI component from this story onward — no component hardcodes its own color.
**Given** the app is running with no samples assigned yet,
**When** the UI renders,
**Then** the `PadGrid` component shows all 32 sample-trigger pads (4 sampler + 4 loop + 4 hotcue + 4 effect, per deck, ×2 decks) arranged as two fully-separated deck panels, each showing an "empty" placeholder in place of a sample name and its LED indicator off (no sample assigned, per AD-10).
**Given** the store's pad state changes (assigned sample name, or its on/blinking LED condition),
**When** a pad's store entry updates,
**Then** the corresponding on-screen pad re-renders with the current sample name and visual LED state (off/on/blinking, AD-10), driven only by reading the store (AD-3) — never by the UI polling MIDI or audio state directly.

### Story 1.5: Sample Assignment via File Browser

As a user,
I want to assign an audio sample to a pad by dragging a file onto it or browsing for one,
So that the pad has something to play. (FR1, FR2, FR13)

**Acceptance Criteria:**

**Given** the on-screen `FileBrowser` component is open,
**When** the user navigates to a folder containing WAV, MP3, FLAC, or OGG files (NFR3) and drags one onto a pad, or clicks a pad then clicks a file,
**Then** the file is decoded once via `decodeAudioData` into a cached `AudioBuffer` keyed by file path (AD-5), and the pad's store entry is updated with the sample reference and a default display name (the file's base name).
**Given** a pad already has a sample assigned,
**When** the user assigns a different sample to the same pad,
**Then** the old cached `AudioBuffer` is replaced (not leaked/duplicated) and the pad's display name updates to the new file's base name.
**Given** the user edits a pad's display name directly in the UI,
**When** they submit a new name,
**Then** the store updates and the on-screen pad label reflects it immediately (FR2).
**And** the file dialog / directory read is performed via the main process and exposed through `contextBridge` (AD-1) — the renderer never calls Node `fs` directly.

### Story 1.6: Per-Pad Channel, Playback Mode, and Gain Trim

As a user,
I want to set each pad's channel, playback mode, and gain trim,
So that I can control how and where each sample plays. (FR3, FR4, FR5)

**Acceptance Criteria:**

**Given** a pad has a sample assigned,
**When** the user opens that pad's configuration control in the UI,
**Then** they can set gain trim (a numeric/slider control) and playback mode (one-shot-retrigger / toggle-play-stop / loop — see FR4 for exact semantics, in particular that toggle-play-stop always restarts from the beginning on each play), and the store updates accordingly.
**Given** any pad (all 32 pads are deck-fixed per FR3, corrected 2026-07-03 — no pad has a user-configurable channel anymore),
**When** the user opens its configuration,
**Then** its channel (1 or 2, derived from whether it's a `deck1-*` or `deck2-*` `PadId`) is shown as read-only information, never an editable control.

### Story 1.7: Trigger Playback from Hardware with LED Feedback

As a user,
I want pressing a physical pad to play its assigned sample and light its LED accordingly,
So that the controller behaves like a real sampler. (FR6, FR7)

**Acceptance Criteria:**

**Given** a pad has a sample assigned with playback mode one-shot-retrigger,
**When** the physical pad is pressed (`padPressed` event with its `PadId`),
**Then** the audio engine stops any instance already playing on that pad (no overlap) and creates a fresh `AudioBufferSourceNode` from the cached buffer, routes it through the fixed AD-4 chain (pad gain → channel volume → EQ → constant-power crossfader gain → master), and the pad's LED switches to blinking for the duration of playback (AD-10), then reverts to on/steady when the source's `onended` fires and dispatches `padPlaybackEnded` (the AD-3 exception) — a single press plays the sample once through to completion; a press while already playing restarts it from the beginning rather than layering a second concurrent instance (corrected 2026-07-03: real-hardware testing showed the original "overlapping instances" reading produced unwanted overlapping playback on repeated presses of a single pad, not the intended "real sampler" feel — see FR4).
**Given** the same pad's mode is toggle-play-stop,
**When** the pad is pressed once,
**Then** a source node is created starting from position 0 and kept playing (LED: blinking) until pressed again, at which point it is explicitly `.stop()`ed (LED: on/steady) — a subsequent press always starts a new node from position 0 again, since the underlying node cannot resume.
**Given** the same pad's mode is loop,
**When** the pad is pressed to arm it,
**Then** a source node with `loop = true` plays continuously (LED: blinking, from the moment of arming — there is no separate "armed but not yet playing" LED condition) until pressed again to disarm and `.stop()` it (LED: on/steady).
**Given** a pad has no sample assigned,
**When** it is pressed,
**Then** nothing plays and the LED stays off (no error, no crash).
**And** in all cases the LED state (off/on/blinking, AD-10) is written to the physical controller via MIDI note on/off output from a single central blink scheduler in the device adapter, reacting to the store's pad state — never by the audio engine writing MIDI directly, and never by per-pad timers.

## Epic 2: Channel Mixing

Users get live physical control of per-channel volume, 3-band EQ, and crossfader balance over the mixer nodes already wired into Epic 1's audio graph.

### Story 2.1: Channel Volume Control

As a user,
I want each channel's physical fader to control that channel's playback volume,
So that I can balance how loud each channel's pads play. (FR8)

**Acceptance Criteria:**

**Given** channel 1's or channel 2's fader is moved (`channelVolumeChanged` event, already emitted by ControllerProfile since Story 1.3, CC 0x36/0x3b),
**When** the store's action handling that event runs,
**Then** the corresponding channel's long-lived channel-volume `GainNode` (already present in the AD-4 chain since Epic 1) has its `AudioParam` ramped to the new value, audibly changing every pad currently routed to that channel.
**And** the on-screen `Fader` component for that channel updates to reflect the new position, driven only by reading the store.
**Given** the user drags the on-screen `Fader` instead of touching the hardware,
**Then** the same store action fires and the channel volume changes identically — hardware and on-screen control are two dispatchers into the same store action, never two separate code paths.

### Story 2.2: Channel EQ Control

As a user,
I want each channel's physical low/mid/high EQ knobs to shape that channel's tone,
So that I can shape the sound of everything playing on that channel. (FR9)

**Acceptance Criteria:**

**Given** a channel's high, mid, or low EQ knob is turned (`eqChanged` event, CC 0x37-39 for channel 1 / 0x3c-3e for channel 2),
**When** the store's action handling that event runs,
**Then** the corresponding channel's matching `BiquadFilterNode` (lowshelf/peaking/highshelf, already present per AD-4) has its gain `AudioParam` ramped to the new value.
**And** the on-screen `EQKnob` component for that band updates to reflect the new position.
**Given** the user turns the on-screen `EQKnob` instead of the hardware,
**Then** the same store action fires and the EQ changes identically, per the same single-dispatch-path rule as Story 2.1.
**And** no per-sample/per-pad EQ exists — turning a channel's EQ affects every pad currently routed to that channel, never a single pad (per AD-4's channel-level-only rule).

### Story 2.3: Crossfader Balance Control

As a user,
I want the physical crossfader to balance channel 1 against channel 2,
So that I can mix between the two channels like a DJ mixer. (FR10)

**Acceptance Criteria:**

**Given** the crossfader is moved (`crossfaderChanged` event, CC 0x3a),
**When** the store's action handling that event runs,
**Then** the crossfader-derived gain stage (already present per AD-4, applied after each channel's EQ and before master destination) adjusts channel 1's and channel 2's relative output using a constant-power (equal-power) taper — each channel's gain follows a sin/cos (or equivalent sqrt) curve of fader position, not a straight line — so perceived loudness stays constant across the sweep.
**And** the on-screen crossfader control updates to reflect the new position.
**Given** the crossfader is at center,
**When** no other volume/EQ change has occurred,
**Then** channel 1 and channel 2 each output at their constant-power center-position gain (≈ -3dB attenuation relative to full, per the equal-power curve — not simply 50%), so the combined perceived loudness matches either channel alone.
**Given** the crossfader is moved fully to one side,
**When** playback is happening on both channels,
**Then** the opposite channel's gain reaches (or approaches) silence while the selected channel reaches full gain, per the constant-power curve's endpoint behavior.

## Epic 3: Preset Management

Users can save, load, and manage multiple named presets capturing everything built in Epics 1-2.

### Story 3.1: Define the Shared Preset Type

As a developer,
I want a single shared `Preset` type authored and landed before any save/load code exists,
So that the save and load stories can't independently invent incompatible shapes, per AD-6's blocking-prerequisite rule.

**Acceptance Criteria:**

**Given** the locked contents a preset must capture — full pad mapping (sample reference, name, channel, playback mode, gain trim, per FR1-FR5), and channel/gain/EQ/volume defaults (per FR8-FR10),
**When** `src/shared/types/preset.ts` is authored,
**Then** it exports one `Preset` type covering all of the above, keyed by the `PadId` type from AD-9 (never a raw note number or array index), and the main-process `contextBridge` read/write API (AD-6) is typed against this exact shape.
**And** no save or load story code exists yet — this story only lands the type and the (empty, stubbed) read/write contextBridge functions (`readPreset`, `writePreset`, `listPresets`), proven with a round-trip unit/integration test against a throwaway fixture, not real UI.

### Story 3.2: Save Current Configuration as a Named Preset

As a user,
I want to save my current pad mappings and mixer settings under a name I choose,
So that I can come back to this setup later. (FR14)

**Acceptance Criteria:**

**Given** the user has assigned samples, playback modes, channel/gain settings on pads, and mixer levels (Epics 1-2),
**When** they choose "Save Preset" in the `PresetManager` UI and enter a name,
**Then** the renderer builds a `Preset` object (Story 3.1's type) from the current store state and calls the `writePreset` `contextBridge` function.
**And** the main process writes it to `app.getPath('userData')/presets/<name>.json` (AD-6) — the renderer never writes the file directly.
**Given** a preset with that name already exists,
**When** the user confirms overwrite (or the UI otherwise disambiguates — implementer's choice, but must not silently clobber without any confirmation),
**Then** the existing file is replaced.

### Story 3.3: Load a Saved Preset

As a user,
I want to load a previously saved preset,
So that my pad mappings and mixer settings are restored exactly as I saved them. (FR15)

**Acceptance Criteria:**

**Given** at least one saved preset exists,
**When** the user selects it in the `PresetManager` UI and confirms load,
**Then** the main process reads the JSON file via `readPreset`, and the renderer replaces the store's pad and channel/mixer state with the preset's contents — restoring sample assignments, names, channels, playback modes, gain trims, and channel/EQ/volume levels.
**And** every sample referenced by the preset is (re-)decoded into the `AudioBuffer` cache (AD-5) as part of the load, not lazily on first trigger.
**Given** the preset references one or more sample files that no longer exist at their saved paths,
**When** the preset is loaded,
**Then** every unaffected pad and setting in the preset loads normally, each affected pad loads with all its other settings intact but shows as unassigned (no sample, no cached buffer, LED off per AD-10), and the app surfaces one user-visible alert (not a silent per-pad-only indicator) listing the missing file path(s) — the load does not fail, crash, or block the rest of the preset from applying, and no exception propagates past the load action.

### Story 3.4: Manage Multiple Named Presets

As a user,
I want to see all my saved presets and delete ones I no longer need,
So that I can keep my preset list organized. (FR16)

**Acceptance Criteria:**

**Given** zero or more presets exist under the presets directory,
**When** the `PresetManager` UI opens,
**Then** it lists every saved preset by name (via `listPresets`), with an empty state shown when none exist.
**Given** the user selects a preset and chooses delete,
**When** they confirm,
**Then** the main process removes that preset's JSON file and the UI's list updates to no longer show it.
**And** deleting a preset never affects the currently loaded/live pad and mixer state in the store — only the persisted file.

## Epic 4: Packaged Desktop Distribution

Users can install and run Sampler as a native app on Ubuntu (AppImage/deb), with a Windows build following, without needing a dev environment.

### Story 4.1: Linux Packaged Build

As a user,
I want to download and run Sampler as a native Ubuntu app,
So that I don't need a development environment to use it. (NFR1, AD-8)

**Acceptance Criteria:**

**Given** the app built in Epics 1-3 runs correctly in dev mode,
**When** `electron-builder` is configured and run for the `linux` target as a job in the CI workflow (Story 1.1),
**Then** it produces both an AppImage and a `.deb` package from the same build, and this job only runs after the lint/typecheck/test job (AD-11, NFR6) has passed.
**Given** a clean Ubuntu machine with neither Node nor the dev toolchain installed,
**When** the AppImage is made executable and launched (or the `.deb` is installed via `apt`/`dpkg`),
**Then** Sampler starts, detects a connected controller (Story 1.2), and all Epic 1-3 functionality works identically to dev mode.

### Story 4.2: Windows Packaged Build via CI

As a user,
I want a Windows build of Sampler,
So that I can run it on Windows once it's available. (NFR1, AD-8)

**Acceptance Criteria:**

**Given** Story 4.1's Linux build pipeline is working,
**When** a CI workflow (e.g. GitHub Actions) runs `electron-builder` for the `win` target on a Windows runner (`windows-latest`),
**Then** it produces a Windows installer/executable — never via a Wine cross-build from the Linux runner (AD-8).
**Given** the built Windows artifact,
**When** it is installed and launched on a Windows machine,
**Then** Sampler starts and its MIDI I/O, audio engine, UI, and preset persistence all function identically to the Linux build (Web MIDI/Web Audio/Electron's file APIs are cross-platform per the stack choice — no Windows-specific code path is expected to diverge).

## Epic 5: Soundcheck (Applause Meter)

Added 2026-10-19, specified through a question-by-question session with the user. The host runs
entertainment votes in which the crowd's reaction to each proposition is measured, and the
loudest reaction wins. Measurements only need to be consistent **within one vote** (relative
dBFS, no SPL calibration, no A-weighting). The whole UI is operator-only, never an audience
display. Out of scope for this epic (separate sessions): ESP32/WLED LED output, the host web
page, and MIDI controller mapping for take start/stop (decided after the first implementation
round).

### Requirements

FR18: The app continuously measures the level of one selected input device while it runs. The
measure is the **energy average over a sliding 2 s window** (mean of squared samples, all
channels pooled, then `10·log10`), expressed in dBFS (0 dBFS = digital full scale; a full-scale
sine reads -3.01 dBFS). The window advances in 20 ms blocks. Capture is raw: no automatic gain
control, noise suppression or echo cancellation on the measurement path.
FR19: The input device is chosen between exactly two options, **USB** and **Internal**. A device
is identified by its identity (the PipeWire/PulseAudio source name), never by USB port. When USB
is chosen but absent, the app falls back to Internal and shows a warning pop-up. The choice is
persisted.
FR20: A compact, always-live readout sits in the top row of the left column: score, a thin bar
and a clipping indicator, refreshed every 0.5 s. During a take it also shows the take number and
the running max.
FR21: A **vote** has N ≥ 2 **takes**, labelled 1..N (no names). The operator starts and stops
each take freely (no fixed duration). A take's result is the **maximum 2 s energy average
reached within the take**, tracked at 20 ms resolution (not only at display ticks). A take
shorter than 2 s has no complete window and is rejected ("too short", nothing stored). After a
take, the next empty take is selected automatically; any take can be selected manually.
Re-recording a take that already has a result asks for confirmation and replaces it.
FR22: Results rank takes by stored dBFS, highlight the winner, show the dB gap to the winner, flag
clipped takes, and show a "too close to call" hint when the top two are within 1 dB.
FR23: Displayed scores map dBFS linearly onto 0–100 over a configurable range
`[bottomDbfs → 0, topDbfs → 100]`. Scores are clamped at 0 but **may exceed 100**. Ranking never
uses the displayed score, only dBFS. Each vote snapshots the range when it is created; the
snapshot follows settings changes only while the vote has no recorded take.
FR24: Each vote is a JSON file under `userData/votes/`, written by the main process **after every
take**. An incomplete vote is resumed as the current vote after an app restart. A compact,
read-only history lists past votes (date/time, winner, winning score, or "incomplete"). Starting
a new vote while the current one is incomplete asks for confirmation.
FR25: A mic toggle button in Playlist B's transport row routes the selected input device into
**channel B's full chain** (volume, EQ, crossfader, master limiter). On/off is a gain ramp. The
path is **forced off while a take records** and restored to its previous state afterwards. It
uses the same USB/Internal setting as the meter; noise suppression is allowed on this path only.
The button state is not saved in presets and is off at startup.
FR26: A gear button in the top row opens the soundcheck settings: device (USB/Internal, with the
device actually in use) and scale range (bottom/top dBFS).
FR27: `ConnectionStatus` keeps only its icon (text moves to a tooltip). The Notes block becomes a
two-tab panel: **Notes** | **Vote**.

NFR7: Level computation runs in the native Rust addon (main process) next to the samples; only
results cross the process boundary, at 2 Hz. The audio callback never blocks or allocates.
NFR8: If the native addon fails to load or no device can be opened, the rest of the app works
normally and the soundcheck UI reports the meter as unavailable.

### Story 5.1: Native Level Meter, Device Selection and Live Readout

As the host,
I want the app to measure the room level continuously from the mic I choose,
So that I can set the mic gain before a vote and trust what is measured. (FR18, FR19, FR20, FR26, FR27-status, NFR7, NFR8)

**Acceptance Criteria:**

**Given** the app starts with USB selected and the Nor-Tec plugged into any port,
**When** the main window is shown,
**Then** the meter runs on the Nor-Tec and the top-row readout updates every 0.5 s.
**Given** USB is selected but no USB input exists,
**When** the meter starts,
**Then** it runs on the Internal mic and a warning pop-up explains the fallback.
**Given** a synthetic full-scale sine,
**When** the Rust meter processes it for ≥ 2 s,
**Then** the window level reads -3.01 dBFS (±0.05), verified by `cargo test`.
**Given** a 2 s burst not aligned on any 0.5 s tick,
**When** a take covers it,
**Then** the take max equals the burst's true 2 s level (20 ms resolution), verified by `cargo test`.
**Given** the native addon cannot be loaded,
**When** the app starts,
**Then** every non-soundcheck feature works and the readout shows "meter unavailable".

### Story 5.2: Votes, Takes and Persistence

As the host,
I want to run a vote of N takes and keep its result,
So that the loudest reaction wins and the result survives a crash. (FR21, FR22, FR23, FR24)

**Acceptance Criteria:**

**Given** a new vote of N takes,
**When** a take is stopped after ≥ 2 s,
**Then** its max dBFS, duration, clipping flag and device are stored, the vote file is written, and the next empty take is selected.
**Given** a take stopped before 2 s,
**When** it stops,
**Then** nothing is stored and a "too short" notice is shown.
**Given** two takes 0.6 dB apart,
**When** results are shown,
**Then** the ranking follows dBFS and a "too close to call" hint is shown.
**Given** a vote with 2 of 3 takes recorded and the app restarted,
**When** the app starts,
**Then** that vote is the current vote with its 2 results.

### Story 5.3: Vote Tab UI

As the host,
I want the vote controls and results in a tab next to my notes,
So that I can run a vote without leaving the main screen. (FR21, FR22, FR24-history, FR27-tabs)

**Acceptance Criteria:**

**Given** the left column,
**When** the Vote tab is selected,
**Then** it shows the setup (number of takes + New vote), the take list with results, Start/Stop, and the compact history.
**Given** a selected take that already has a result,
**When** Start is pressed,
**Then** a confirmation dialog is shown before the take is replaced.

### Story 5.4: Mic to Channel B

As the host,
I want to talk into the mic through channel B,
So that I can announce propositions through the same mixer. (FR25)

**Acceptance Criteria:**

**Given** the mic button in Playlist B's transport row is on,
**When** I speak,
**Then** my voice goes through channel B's volume, EQ and crossfader.
**Given** the mic button is on,
**When** a take starts,
**Then** the mic path ramps to silence and the button shows it is locked; **when** the take stops, the mic path returns to on.
