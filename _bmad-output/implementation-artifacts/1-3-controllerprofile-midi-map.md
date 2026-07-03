---
epic_num: 1
story_num: 3
story_key: 1-3-controllerprofile-midi-map
baseline_commit: 2c1eae1927d48ee8dc5060136c6b6d77d5cadca6
---

# Story 1.3: ControllerProfile MIDI Map

Status: review

## Story

As a user,
I want every physical pad press to be recognized by the app as a distinct, correctly-identified pad,
so that the app can react to the right pad. (supports FR6, FR7, FR17)

## Acceptance Criteria

1. **Given** the `ControllerProfile` module is authored by transcribing the note/CC table directly from the shipped Mixxx preset (`Hercules DJ Control Instinct.midi.xml`), per AD-2, **when** any of the 4 Sampler pads (notes 0x5-0x8), the 8 deck-1 pads (notes 0x9-0x10), or the 8 deck-2 pads (notes 0x23-0x2a) sends a note-on message, **then** `ControllerProfile` emits a `padPressed` logical event carrying that pad's stable `PadId` (AD-9) — never the raw note number — to any subscriber.
2. **And** a note-off on the same note emits a corresponding `padReleased` event with the same `PadId`.
3. **Given** a CC message arrives on 0x36/0x3b (volume), 0x37-39/0x3c-3e (EQ), or 0x3a (crossfader), **then** `ControllerProfile` emits the corresponding logical event (`channelVolumeChanged`, `eqChanged`, `crossfaderChanged`) — these events are emitted starting this story but are not consumed until Epic 2.
4. **And** the `PadId` and logical event types live in `src/shared/types/` (AD-9) so later stories can import them without redefining the shape.

[Source: _bmad-output/planning-artifacts/epics.md#Story 1.3: ControllerProfile MIDI Map]

## Ground Truth (extracted 2026-07-03, verified programmatically against the real file on this machine)

**Source file**: `/usr/share/mixxx/controllers/Hercules DJ Control Instinct.midi.xml` (installed via the `mixxx` apt package, present on this dev machine). Do not re-derive this table from the architecture spine's summary diagram or from memory — read the real file if anything below needs re-verification; the spine's diagram is a summary, this table (parsed directly from the XML via Python's `xml.etree.ElementTree`) is the actual transcription source AD-2 requires.

**Important quirk found in the source XML** (documented for the implementer, does not change the design below): every target note (0x5-0x10, 0x23-0x2a) has *two* `<control>` entries in the XML — one with `status=0x80` (note-off) and one with `status=0x90` (note-on) — and Mixxx binds both to (usually) the same action, since Mixxx's own binding is to a different piece of software than ours. For two note pairs specifically (`0xa`/`0xb` on deck 1, `0x24`/`0x25` on deck 2), the Mixxx "key" each status maps to is swapped between the 0x80 and 0x90 entries (e.g. note `0xa`'s 0x80 entry says `reloop_exit`, its 0x90 entry says `loop_out`). **This is irrelevant to us** — we don't use Mixxx's `group`/`key` fields at all, only the raw `(status, midino)` pairs, and every note has both a proper note-on and note-off entry regardless of this quirk. Standard MIDI semantics apply: `status=0x90` (note-on, note-on with velocity 0 also counts as note-off per the MIDI spec) = press, `status=0x80` (note-off) = release, for the same note number, in both cases.

### PadId table (20 sample-trigger pads)

| Note (hex) | `PadId` | Channel |
| --- | --- | --- |
| 0x5 | `sampler-1` | configurable (Sampler pad, not deck-bound) |
| 0x6 | `sampler-2` | configurable |
| 0x7 | `sampler-3` | configurable |
| 0x8 | `sampler-4` | configurable |
| 0x9 | `deck1-loop-in` | 1 (fixed) |
| 0xa | `deck1-reloop-exit` | 1 (fixed) |
| 0xb | `deck1-loop-out` | 1 (fixed) |
| 0xc | `deck1-loop-halve` | 1 (fixed) |
| 0xd | `deck1-hotcue-1-activate` | 1 (fixed) |
| 0xe | `deck1-hotcue-2-activate` | 1 (fixed) |
| 0xf | `deck1-hotcue-1-clear` | 1 (fixed) |
| 0x10 | `deck1-hotcue-2-clear` | 1 (fixed) |
| 0x23 | `deck2-loop-in` | 2 (fixed) |
| 0x24 | `deck2-reloop-exit` | 2 (fixed) |
| 0x25 | `deck2-loop-out` | 2 (fixed) |
| 0x26 | `deck2-loop-halve` | 2 (fixed) |
| 0x27 | `deck2-hotcue-1-activate` | 2 (fixed) |
| 0x28 | `deck2-hotcue-2-activate` | 2 (fixed) |
| 0x29 | `deck2-hotcue-1-clear` | 2 (fixed) |
| 0x2a | `deck2-hotcue-2-clear` | 2 (fixed) |

(PadId naming reflects the physical button labeling a user would recognize on the hardware, per AD-9's intent — not Mixxx's internal DJ-action semantics, which we don't use.)

### CC control table (mixer, consumed starting Epic 2)

| CC (hex) | Control |
| --- | --- |
| 0x36 | Channel 1 volume |
| 0x37 | Channel 1 EQ high |
| 0x38 | Channel 1 EQ mid |
| 0x39 | Channel 1 EQ low |
| 0x3a | Crossfader (Master) |
| 0x3b | Channel 2 volume |
| 0x3c | Channel 2 EQ high |
| 0x3d | Channel 2 EQ mid |
| 0x3e | Channel 2 EQ low |

## Tasks / Subtasks

- [x] Task 1: Author the `PadId` type and literal note/CC tables (AC: #1, #4)
  - [x] `src/shared/types/padId.ts` — `PadId` union (20 values) + `ALL_PAD_IDS`.
  - [x] `src/shared/types/midiEvents.ts` — `PadPressedEvent`/`PadReleasedEvent`/`ChannelVolumeChangedEvent`/`EqChangedEvent`/`CrossfaderChangedEvent`, unioned as `MidiLogicalEvent`. CC values normalized to `0..1` in `parseMidiMessage`, not left raw.
  - [x] `src/renderer/src/midi/controllerProfile.ts` — literal `NOTE_TO_PAD_ID`/`CC_TO_CONTROL` tables, copied exactly from this story's Ground Truth section (itself extracted programmatically from the real XML, not retyped from memory).
- [x] Task 2: Parse raw MIDI bytes into logical events (AC: #1, #2, #3)
  - [x] `parseMidiMessage(data: Uint8Array): MidiLogicalEvent | null` — masks `data[0] & 0xf0` for message type, handles note-on/off (including velocity-0-as-release), CC lookup with `0..1` normalization, returns `null` for anything unrecognized.
  - [x] Pure function, no store/`MIDIAccess` access — fully unit-tested with literal byte arrays.
- [x] Task 3: Wire real MIDI input to `controllerProfile.ts` and the store (AC: #1, #2, #3)
  - [x] `connection.ts` extended: `attachMessageHandler` sets `input.onmidimessage`, calling `parseMidiMessage` then dispatching to the matching store action via `dispatchLogicalEvent`.
  - [x] Detach/reattach handled: `attachMessageHandler` nulls out the previous port's `onmidimessage` before attaching to a new one, tracked via a module-level `attachedInput` reference, re-run every `onstatechange`.
- [x] Task 4: Extend the Zustand store for pad and mixer state (AC: #1, #2, #3)
  - [x] `appStore.ts` extended (same store, not a second one) with `pads: Record<PadId, PadState>` (all 20 initialized `pressed: false`) + `padPressed`/`padReleased` actions.
  - [x] `mixer: { channel1, channel2, crossfader }` slice added, defaults `volume: 1`, `eq*: 0.5`, `crossfader: 0.5`, with `setChannelVolume`/`setEq`/`setCrossfader` actions.
- [x] Task 5: Tests (AC: all — AD-11/NFR6)
  - [x] `controllerProfile.test.ts`: all 20 pads × note-on/note-off/velocity-0 (60 cases via `it.each`), all 9 CCs, unrecognized note/CC → `null`, unrecognized message type → `null`, plus a regression guard that the note table covers exactly `ALL_PAD_IDS` with no gaps/duplicates.
  - [x] `appStore.test.ts` extended: pad initial state, `padPressed`/`padReleased` isolation, `setChannelVolume`/`setEq`/`setCrossfader` per-channel/band isolation.
  - [x] `e2e/app.spec.ts`: added a smoke test asserting zero `[pageerror]` entries after MIDI wiring settles (1s wait) — run by the user with real hardware attached and actively sending messages, the strongest signal this doesn't crash under live traffic.
- [x] Task 6: Real-hardware empirical verification — **completed, not just attempted**
  - [x] User pressed all 4 Sampler pads, several deck hotcue/loop buttons, and moved the crossfader/both channel volumes/all 6 EQ bands with a temporary `console.log` of every dispatched logical event. All confirmed correctly registering with the right `PadId`/channel/band. Temporary diagnostic removed after confirmation (same pattern as Story 1.2).
  - [x] **Scope boundary surfaced and confirmed during this verification**: user asked about wiring additional hardware controls (play/cue/sync/pitch/search/PFL/load-track buttons — real buttons on the physical device, visible in the Mixxx XML, but outside the 20 sample-trigger pads). These are DJ deck-transport controls with no defined behavior in Sampler's locked FRs. User chose not to wire them now, deferring as a future product-scope decision rather than emitting dead/unconsumed events. Logged to the architecture memlog; no code changes made for these controls.
- [x] Task 7: Final acceptance pass
  - [x] `npm run lint`, `npm run typecheck`, `npm test` (88/88) clean, agent-run. `npm run dev` + live hardware verification, user-run and confirmed working.
  - [x] File List and Change Log updated below.

## Dev Notes

- **Read before starting**: both prior stories' Dev Agent Records.
  - Story 1.1: `sandbox: false` and `base: './'` must not regress.
  - Story 1.2: MIDI permission handlers already grant both `midi`/`midiSysex` (AD-7 amended) — don't touch `src/main/index.ts`'s permission code. `findHerculesPort`/`initMidiConnection` already exist in `src/renderer/src/midi/connection.ts` — this story extends that file, not replace it. The Zustand store already exists at `src/renderer/src/store/appStore.ts` with a `midiConnection` slice — extend it, don't create a second store (AD-3).
- **Path convention** (established in Story 1.2, deviating from the spine's idealized tree): all renderer TypeScript source lives under `src/renderer/src/`, not `src/renderer/`. `controllerProfile.ts` goes in `src/renderer/src/midi/`, alongside `connection.ts`.
- AD-2 (spine): `ControllerProfile`'s table must be transcribed literally from the real XML file — this story's Ground Truth section above already did that extraction programmatically (not by eye — a manual read of the XML found an apparent inconsistency that turned out to be a red herring once parsed properly; trust the table above, it was cross-checked against the actual file on this machine, not reconstructed from the spine's summary).
- AD-9 (spine): `PadId` is a stable string-literal type, never a raw note number, used everywhere downstream (store, later: audio engine, UI, presets).
- AD-3 (spine): store is the single state authority; `ControllerProfile`'s parsed events are dispatched into the (already-existing) store via named actions, never a separate event emitter or ad hoc pub-sub.
- **Agent sandbox constraint** (Stories 1.1/1.2): the agent cannot launch real Electron GUI processes. `npm run dev` and `npm run test:e2e` must be run by the user. This story additionally needs the user to physically press pads, which only they can do — Task 6 is inherently manual and should not be treated as something the agent can approximate or skip.
- This story does **not** implement pad-to-sample playback (Story 1.7) or the pad-grid UI (Story 1.4) — it only wires raw MIDI to typed logical events landing in store state. `pads[padId].pressed` existing and toggling correctly is the full scope; nothing needs to *react* to it yet beyond the store update itself.

### Project Structure Notes

- New: `src/shared/types/padId.ts`, `src/shared/types/midiEvents.ts`, `src/renderer/src/midi/controllerProfile.ts` (+ its test).
- Modified: `src/renderer/src/midi/connection.ts` (wire `onmidimessage`), `src/renderer/src/store/appStore.ts` (extend, don't replace), `e2e/app.spec.ts` (smoke assertion).

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 1.3: ControllerProfile MIDI Map]
- [Source: _bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/ARCHITECTURE-SPINE.md#AD-2] — ControllerProfile single source of truth
- [Source: _bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/ARCHITECTURE-SPINE.md#AD-9] — PadId invariant
- [Source: _bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/ARCHITECTURE-SPINE.md#AD-3] — single store rule
- [Source: _bmad-output/implementation-artifacts/1-2-midi-controller-detection-connection.md#Dev Agent Record] — existing `connection.ts`/`appStore.ts` shape, path convention, real hardware confirmed working, AD-7 amendment
- Ground Truth table above: extracted 2026-07-03 via `xml.etree.ElementTree` directly against `/usr/share/mixxx/controllers/Hercules DJ Control Instinct.midi.xml` on this machine (installed by the `mixxx` apt package) — this is the literal AD-2 source, re-verify against that file directly if anything here is in doubt, not against this story's summary of it.

## Dev Agent Record

### Agent Model Used

Claude Sonnet 5 (claude-sonnet-5)

### Debug Log References

- Ground truth extracted via a Python script using `xml.etree.ElementTree` directly against `/usr/share/mixxx/controllers/Hercules DJ Control Instinct.midi.xml`, present on this dev machine (installed by the `mixxx` apt package) — not reconstructed from the spine's summary diagram, per AD-2.
- Full trail in `.memlog.md`, entry 56 (transport-control scope decision).

### Completion Notes List

- **No transcription bugs found** despite the source XML being considerably messier than the spine's summary suggested (every target note has duplicate `0x80`/`0x90` entries, and Mixxx's own "key" binding for two note pairs — `0xa`/`0xb`, `0x24`/`0x25` — is swapped between the two statuses). A manual read of the raw XML initially found an apparent inconsistency; re-verifying with a proper XML parser (rather than reading 1300 lines of XML by eye) resolved it as irrelevant to our needs — we only use `(status, note)` pairs, never Mixxx's `group`/`key` semantics, so the swap doesn't affect our table at all. All 20 pads and 9 CCs confirmed correct against real hardware with zero corrections needed.
- **Scope held under pressure**: after confirming everything worked, the user asked to wire additional real physical buttons (play/cue/sync/pitch bend/search/PFL/load-track). These exist on the hardware and in the Mixxx XML, but have no defined behavior in Sampler's locked FRs (a sample-trigger + 2-channel mixer app, not a deck player). Surfaced this as a scope question rather than silently wiring or silently refusing; user agreed to defer. Recorded as a decision, not implemented.
- Task ordering deviation: implemented Task 4 (store extension) before completing Task 3 (wiring), since Task 3's dispatch logic needs the store actions Task 4 defines — a natural small reordering for a circular dependency between adjacent tasks, not a scope change.
- `npm audit`: 0 vulnerabilities (no new dependencies added this story).

### File List

**New:**
- `src/shared/types/padId.ts`
- `src/shared/types/midiEvents.ts`
- `src/renderer/src/midi/controllerProfile.ts`, `src/renderer/src/midi/controllerProfile.test.ts`

**Modified:**
- `src/renderer/src/midi/connection.ts` — added `dispatchLogicalEvent`, `attachMessageHandler`/`attachedInput` tracking, wired into `updateConnectionFromAccess`.
- `src/renderer/src/store/appStore.ts` — added `pads`/`padPressed`/`padReleased` and `mixer`/`setChannelVolume`/`setEq`/`setCrossfader`.
- `src/renderer/src/store/appStore.test.ts` — added tests for the new slices/actions.
- `e2e/app.spec.ts` — added the no-page-errors-under-live-MIDI-traffic smoke test.

**Modified (planning artifacts, same story):**
- `_bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/.memlog.md` — entry 56 (transport-controls scope decision).

## Change Log

- 2026-07-03: Story 1.3 implemented — `ControllerProfile` module with literal note/CC tables (extracted programmatically from the real Mixxx XML on this machine), pure MIDI-byte parser, wired into the existing MIDI connection and store from Story 1.2. All 20 pads and 9 mixer CCs confirmed correct against real hardware with zero transcription errors. User declined to wire additional deck-transport buttons (play/cue/sync/etc.) as out of locked scope.
