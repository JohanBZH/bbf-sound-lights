---
epic_num: 1
story_num: 7
story_key: 1-7-trigger-playback-led-feedback
---

# Story 1.7: Trigger Playback from Hardware with LED Feedback

Status: review

## Story

As a user,
I want pressing a physical pad to play its assigned sample and light its LED accordingly,
so that the controller behaves like a real sampler. (FR6, FR7)

## Acceptance Criteria

(verbatim from epics.md; see file for full context)

1. One-shot-retrigger: pressing stops any instance already playing on that pad and creates a fresh `AudioBufferSourceNode` from the cached buffer, routed through the fixed AD-4 chain; LED blinks for the duration; a press while already playing restarts from the beginning rather than layering a second concurrent instance (**amended 2026-07-03** — see Amendment section below; the original wording, allowing overlap, was wrong).
2. Toggle-play-stop: first press starts a node from position 0 (LED blinking) and keeps it playing until pressed again, at which point it is explicitly `.stop()`ed (LED on/steady); a later press always restarts from position 0.
3. Loop: press to arm starts a `loop = true` node (LED blinking); press again disarms and `.stop()`s it (LED on/steady).
4. No sample assigned: pressing does nothing, LED stays off, no error/crash.
5. LED state (off/on/blinking, AD-10) is written to the controller via MIDI note on/off from a single central blink scheduler in the device adapter, reacting to store state — never from the audio engine directly, never from per-pad timers.

## Amendment (2026-07-03, post real-hardware playback test)

Real-hardware testing (Task 5) confirmed the LED byte protocol hypothesis worked with no correction needed. But it also surfaced a genuine spec error, not an implementation bug: one-shot-retrigger's original AC/AD-4 wording ("presses that overlap a still-playing instance start an additional concurrent instance") is **not** what the user wants. Confirmed intent: *"One shot retrigger means each press restart the track from the beginning and stops the previous instance. No overlapping, no independent voice. if only one click, track plays only once."*

This has been corrected at every layer: `epics.md` FR4 and Story 1.7's AC #1 (above, already edited in place per this project's amendment convention), `ARCHITECTURE-SPINE.md` AD-4, and this story's Scope Note/Tasks below (left in their original form below for the historical record of what was actually built first, since the Scope Note's underlying mechanism — reacting to `pressed` transitions for one-shot mode — did not need to change, only the node-lifecycle policy inside `startOneShot`). The corrected policy: **one-shot-retrigger now shares the same single-tracked-node-per-pad model as toggle-play-stop/loop** — on each press, any existing node for that pad has its `onended` handler detached (so cutting it short doesn't spuriously dispatch `padPlaybackEnded`) and is `.stop()`ed, then a fresh node is created and started. No overlap counting is needed anymore; `activeOneShotCounts` is removed in favor of reusing the same `activeNodes: Map<PadId, AudioBufferSourceNode>` toggle/loop already used.

New Task 7 (below) tracks this correction's implementation and tests.

## Scope Note (read first)

This story has two genuinely separate halves, and only one of them is hardware-ambiguous:

**A. Audio playback engine — fully spec'd, no hardware unknowns.** AD-4's node graph and per-mode lifecycle rules are exact and testable without real hardware (fake/mock `AudioContext` in unit tests, same approach any Web Audio test suite uses).

**B. LED MIDI output — the note/velocity/channel protocol for lighting an LED is NOT yet empirically verified**, unlike every *input* mapping in `controllerProfile.ts`, which was reverse-engineered against real hardware over Stories 1.2-1.4. The working assumption for this story (consistent with common DJ-controller convention, and worth trying first) is: send a `note-on` (`0x90`, same note number as the pad's input note, non-zero velocity) to turn an LED on/blinking-on-frame, and `note-off`/`note-on-velocity-0` to turn it off/blinking-off-frame, on the same MIDI output port the device exposes. **This is a hypothesis, not a locked fact.** The implementation isolates this behind one function (`sendPadLed`) specifically so it can be corrected in one place, the same way `NOTE_TO_PAD_ID` was corrected after Story 1.4's hardware diagnostics. Task 5 below is a hard checkpoint: do not mark this story `review` until the user has confirmed on real hardware whether LEDs actually light, and — if they don't, or light the wrong pad, or need a different velocity for color — the byte protocol has been corrected the same way prior MIDI mapping bugs were (raw-byte diagnostic logging + a physical test, not more guessing).

**New store field**: `playing: boolean` per pad (distinct from the existing `pressed`, which reflects the *physical button* state and already exists from Story 1.2 — `playing` reflects whether the pad's *audio* is currently sounding/armed, which is what AD-10's "blinking" condition is keyed on).

**Store-side mode logic, not audio-engine-side**: whether a press starts, stops, or restarts playback is *decided inside the `padPressed` store action* (which already has access to `playbackMode` and `filePath` on the same pad), not inside the audio engine. This keeps AD-3 clean: the audio engine only ever reads `playing`/`playbackMode`/`filePath` transitions and reacts, and calls exactly one action (`padPlaybackEnded`) — it never decides *whether* to toggle. Concretely, `padPressed`:
- if the pad has no `filePath`: `playing` stays `false` (AC #4).
- if `playbackMode === 'one-shot-retrigger'`: `playing` is set to `true` (idempotent if already `true` — the audio engine is responsible for allowing overlap when it sees this by always creating a fresh source node, not by the store tracking a count).
- if `playbackMode` is `'toggle-play-stop'` or `'loop'`: `playing` flips (`!playing`).

**Audio engine reacts to store transitions it observes via a store subscription** (`useAppStore.subscribe`), diffing previous vs. next pad state per tick — but note `playing` alone cannot signal "pressed again while already playing" for one-shot mode, since `padPressed` idempotently sets `playing: true` (it was already `true`, so the value doesn't change and no transition is observed). The two modes therefore key off different fields, both of which already exist and already change reliably on every physical press/release cycle:
- **one-shot-retrigger**: react to `pressed` transitioning `false → true` (the existing physical press signal from Story 1.2 — a real button always sends a note-off between two note-ons, so this reliably fires once per press even for rapid repeated hits) — create a fresh source node each time, ignoring `playing` entirely for this mode.
- **toggle-play-stop / loop**: react to `playing` transitioning `false → true` (start a single tracked node, `loop=true` for loop mode) and `true → false` (`.stop()` the tracked node) — `playing` is the correct signal here specifically because the store already flips it on every press for these two modes.
- A node's `onended` handler always dispatches `padPlaybackEnded(padId)` — the store action is idempotent (`playing: false` whether it was already `false` or not), so no special-casing is needed to distinguish "ended naturally" from "explicitly stopped, then `onended` fired anyway."
- One-shot overlap counting: the audio engine keeps a private (not store-visible) `Map<PadId, number>` of in-flight source-node counts per pad, purely so `onended` only calls `padPlaybackEnded` once the last overlapping instance for that pad finishes.

**Gain trim application**: the per-pad gain node's `gain.value` is initialized from `pads[padId].gainTrim` (Story 1.6) at node-creation time and updated live via a param ramp when `gainTrim` changes, consistent with AD-4's "persist for app lifetime, mutated via AudioParams" rule for the non-ephemeral nodes.

## Tasks / Subtasks

- [x] Task 1: `playing` field and mode-aware `padPressed`/`padPlaybackEnded` store logic (AC: #1, #2, #3, #4)
  - [x] Add `playing: boolean` to `PadState` (default `false`, added to `initialPads`).
  - [x] Rewrite `padPressed` per the Scope Note's mode-aware logic (still spreads existing pad state — do not reintroduce the Story 1.5 clobbering bug).
  - [x] Add `padPlaybackEnded(padId: PadId): void` action — sets `playing: false`, nothing else (this is the AD-3 exception action; keep its body minimal and obviously-idempotent).
  - [x] Unit tests: no-sample press leaves `playing` false; one-shot press sets `playing` true and a second press while already `true` leaves it `true`; toggle-mode press flips `playing` true then false then true again; loop-mode press flips identically; `padPlaybackEnded` sets `playing` false without touching `filePath`/`sampleName`/`gainTrim`/`playbackMode`.
- [x] Task 2: Audio engine — persistent per-channel and per-pad graph (AD-4, AD-5) (AC: #1, #2, #3, #4)
  - [x] Create `src/renderer/src/audio/audioEngine.ts`, exporting `initAudioEngine(): void` (idempotent — safe to call more than once, e.g. across test re-renders or React StrictMode double-invocation).
  - [x] Build, once, per channel (1 and 2): `channel volume GainNode → BiquadFilterNode(lowshelf) → BiquadFilterNode(peaking) → BiquadFilterNode(highshelf) → crossfader GainNode → context.destination`, matching AD-4's fixed order.
  - [x] Build, once, per pad: a `GainNode` (trim) connected to its channel's volume `GainNode` input.
  - [x] Subscribe to `mixer` state changes; on change, ramp the relevant `AudioParam`s (`volume.gain`, the 3 filter `gain`/`frequency` params as applicable, crossfader-derived gain on both channels using the already-established constant-power curve from Epic 2's crossfader work if it exists yet, otherwise a simple linear split as a placeholder — check Epic 2's status before assuming it's unbuilt) using short linear ramps (`linearRampToValueAtTime`), not instant `.value =` jumps.
  - [x] Subscribe to `pads` state changes; on each pad's `gainTrim` change, ramp its trim `GainNode`.
  - [x] Unit tests using a minimal fake/mock `AudioContext`/`GainNode`/`BiquadFilterNode`/`AudioBufferSourceNode` (no real Web Audio needed — Vitest/jsdom doesn't implement it anyway): assert the graph is built with the right node count/connections once, and that calling `initAudioEngine()` twice doesn't double-build it.
- [x] Task 3: Audio engine — playback trigger/stop logic per mode (AD-4) (AC: #1, #2, #3, #4)
  - [x] Inside the same `pads` subscription, diff previous vs. next `playing` per pad and react per the Scope Note's transition rules.
  - [x] One-shot-retrigger: on `false→true`, if `getCachedSample(filePath)` returns a buffer, create a fresh `AudioBufferSourceNode`, connect to that pad's trim `GainNode`, `.start()`, increment the private overlap counter, and on `onended` decrement it and dispatch `padPlaybackEnded(padId)` only when it reaches 0.
  - [x] Toggle-play-stop: on `false→true`, create one source node from position 0, track it as "the" active node for that pad; on `true→false`, `.stop()` the tracked node and clear the reference.
  - [x] Loop: identical to toggle-play-stop but `loop = true` (and `loopStart = 0`, `loopEnd = buffer.duration`) on the created node.
  - [x] No sample assigned: `playing` never becomes `true` per Task 1's store logic, so this case naturally does nothing — add a defensive unit test confirming the audio engine doesn't throw if it somehow observes a `playing: true` pad with `filePath: null` (shouldn't happen, but AD-3 boundary code should not trust its inputs blindly).
  - [x] Unit tests (fake AudioContext/buffer/source-node harness): one-shot creates a new source per press even while a previous one is still "playing" (mock `onended` never fired) — assert 2 source-node creations for 2 rapid presses; toggle-mode creates exactly one node on first press and calls `.stop()` on second press, not a second `.start()`; loop-mode's created node has `loop = true`; `onended` firing dispatches `padPlaybackEnded`.
  - [x] Wire `initAudioEngine()` into `App.tsx`'s existing `useEffect` alongside `initMidiConnection()`.
- [x] Task 4: LED central blink scheduler — output plumbing and (hypothesis-labeled) byte protocol (AC: #5)
  - [x] Extend `connection.ts`'s `updateConnectionFromAccess` to also find the matching `MIDIOutput` (reuse `findHerculesPort` against `midiAccess.outputs.values()`) and pass it to a new `src/renderer/src/midi/ledScheduler.ts` module's `setLedOutput(output: MIDIOutput | null): void`.
  - [x] Build `PAD_ID_TO_NOTE: Record<PadId, number>` in `controllerProfile.ts` as the exact reverse of `NOTE_TO_PAD_ID` (generated once from it, not hand-duplicated, so the two can never drift) and export it.
  - [x] `ledScheduler.ts`: `sendPadLed(output: MIDIOutput, padId: PadId, on: boolean): void` — sends `[0x90, PAD_ID_TO_NOTE[padId], on ? 0x7f : 0x00]` (the labeled hypothesis from the Scope Note). Keep this one function as the sole place that constructs the LED MIDI bytes.
  - [x] `ledScheduler.ts`: a single `setInterval`-driven scheduler (e.g. every 300ms, a typical blink rate) that, for every `PadId`, computes the AD-10 LED condition from store state (`off`: no `filePath`; `on`/steady: `filePath` set and not `playing`; `blinking`: `playing`, alternating each tick) and calls `sendPadLed` accordingly — started once from `initLedScheduler()`, not per-pad timers.
  - [x] Unit tests: LED condition computation is a pure function, testable without any MIDI I/O — `off` when unassigned, `on` steady when assigned-not-playing, alternating on `blinking` across consecutive ticks; `sendPadLed` byte construction is a pure function, unit-testable by asserting on a mock `MIDIOutput.send` call's arguments.
  - [x] Wire `initLedScheduler()` into `App.tsx`'s `useEffect`.
- [x] Task 5: **Real-hardware LED verification checkpoint — hard gate, user-run** (AC: #5)
  - [x] Hand off to the user: run `npm run dev`, assign a sample to a pad, press it, and report whether that pad's physical LED does anything (lights steady before pressing since a sample is assigned, blinks while playing, returns to steady after). If nothing happens, or the wrong pad lights, or a raw byte capture is needed (same diagnostic pattern as Story 1.4's pad-note discovery): iterate on `sendPadLed`'s byte protocol until it's empirically correct, and record the correction plus its evidence in `.memlog.md` and this story's Dev Agent Record, the same way AD-7's sysex requirement and Story 1.4's pad notes were corrected. **Result: confirmed working, no byte-protocol correction needed.**
  - [x] Do not mark this story `Status: review` until this checkpoint is either confirmed working or explicitly deferred by the user with a documented reason.
- [x] Task 6: Final acceptance pass
  - [x] `npm run lint`, `npm run typecheck`, `npm test` clean (agent-run). `npm run dev` (manual playback + LED check per Task 5) + `npm run test:e2e` (user-run, extend the existing spec minimally — real audio playback and real LED hardware are not meaningfully assertable from Playwright, so the e2e addition here is limited to "no page errors after pressing a pad with a sample assigned," not playback/LED correctness itself).
  - [x] Update File List and Change Log.
- [x] Task 7: **One-shot-retrigger overlap correction** (AC: #1, amended) — see Amendment section above
  - [x] Unify `startOneShot` onto the same `activeNodes: Map<PadId, AudioBufferSourceNode>` toggle/loop already use: on press, detach the existing tracked node's `onended` (if any) and `.stop()` it, then create+track+start a fresh node.
  - [x] Remove `activeOneShotCounts` — no longer needed once overlap can't happen.
  - [x] Update `audioEngine.test.ts`: the old "2 rapid presses create 2 concurrent sources, both independently playing" test is replaced with "second press stops the first instance and starts a fresh one," plus a dedicated test confirming the cut doesn't spuriously dispatch `padPlaybackEnded`, plus a single-press-plays-through-normally test.
  - [x] Re-run full suite/lint/typecheck; update this story's File List/Change Log/Completion Notes.

## Dev Notes

- Read Story 1.6's Dev Agent Record before starting: the state-merge (`...state.pads[padId]` spread) and RTL/jsdom (`Object.defineProperty` not `vi.stubGlobal`) bugfix patterns both apply again here.
- AD-3's audio-engine exception is exactly one action, `padPlaybackEnded` — do not add any other store-writing path from `audioEngine.ts`.
- AD-4's node graph is fixed; Epic 2 hasn't landed yet, so this story is what first wires real volume/EQ/crossfader param values into the audio graph (Epic 2's later stories add richer physical-control-to-param mapping, not the graph itself). The crossfader curve is a **locked decision** (`.memlog.md` entry 48, 2026-07-02): **constant-power** (equal-power sin/cos or sqrt taper), not linear — `crossfader ∈ [0,1]`, `channel1Gain = cos(crossfader * π/2)`, `channel2Gain = sin(crossfader * π/2)` (or the equivalent sqrt form), applied as each channel's crossfader `GainNode` value.
- AD-5: reuse `getCachedSample`/`decodeAndCacheSample` from `sampleCache.ts` — never re-decode in the audio engine.
- AD-9: `PAD_ID_TO_NOTE` must be the literal reverse of `NOTE_TO_PAD_ID`, not a second hand-authored table (drift risk).
- **Agent sandbox constraint**: `npm run dev` and `npm run test:e2e` must be run by the user — this is especially load-bearing for this story since Task 5's entire purpose is a real-hardware check the agent cannot perform itself.

### Project Structure Notes

- New: `src/renderer/src/audio/audioEngine.ts` (+ test), `src/renderer/src/midi/ledScheduler.ts` (+ test).
- Modified: `src/renderer/src/store/appStore.ts` (+ test), `src/renderer/src/midi/controllerProfile.ts` (+ `PAD_ID_TO_NOTE`, + test), `src/renderer/src/midi/connection.ts` (output port discovery), `src/renderer/src/App.tsx` (wire both new `init*` calls), `e2e/app.spec.ts`.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 1.7: Trigger Playback from Hardware with LED Feedback]
- [Source: ARCHITECTURE-SPINE.md#AD-3, AD-4, AD-5, AD-9, AD-10]
- [Source: 1-6-per-pad-channel-mode-gain.md#Dev Agent Record] — bugfix patterns to reapply

## Dev Agent Record

### Agent Model Used

Claude Sonnet 5 (claude-sonnet-5)

### Debug Log References

None — all tests passed following each red-then-green step; no runtime debugging needed for Tasks 1-4.

### Completion Notes List

- Store design settled on two distinct transition signals rather than one: `pressed` (false→true) drives one-shot-retrigger triggering, `playing` (false→true / true→false) drives toggle/loop start-stop. This was discovered while writing the audio-engine tests: a `playing`-only design can't distinguish "pressed again while already playing" from "no change" for one-shot mode, since the store idempotently re-sets `playing: true`. Documented in the Scope Note before implementation, not discovered mid-code.
- `padPlaybackEnded` kept deliberately trivial (`playing: false`, nothing else) and idempotent, satisfying AD-3's single-exception rule without any special-casing for "ended naturally" vs. "explicitly stopped."
- One-shot overlap counting lives entirely inside `audioEngine.ts` as a private `Map`, never touching the store — the store only ever sees the final `padPlaybackEnded` call once the last overlapping instance finishes.
- Audio engine unit tests use a hand-built fake `AudioContext`/`GainNode`/`BiquadFilterNode`/`AudioBufferSourceNode` (jsdom has no real Web Audio implementation). Discovered and fixed a test-authoring bug during development: combining `vi.resetModules()` with a dynamic `import('./audioEngine')` per test caused the freshly-imported module to bind to a *different* instance of the `appStore` module than the one the test file's static `useAppStore` import referenced, so the subscription never fired and no sources were ever created. Fixed by switching to a single static import, one `initAudioEngine()` call in `beforeAll`, and per-test store-state resets instead of module resets — worth flagging for future stories using the same fake-Web-Audio-context pattern.
- Crossfader implemented as the locked constant-power curve (`.memlog.md` #48) via `cos`/`sin` split — this is the first place it's actually wired into the audio graph, since Epic 2 (which will add richer physical-control mapping) hasn't started.
- EQ value-to-dB mapping (`(value - 0.5) * 48`, i.e. ±24dB range, 0.5 = neutral) is a judgment call not specified by any AD — flagging it here since it affects perceived EQ "feel" and may need tuning once heard on real hardware, but it's not gated by any AC in this story.
- LED byte protocol (`sendPadLed`) is explicitly a **labeled hypothesis**, not verified — see the Scope Note and Task 5. Isolated in one function specifically so it's a one-line fix if wrong, same pattern as the `NOTE_TO_PAD_ID` corrections in Story 1.4.
- `PAD_ID_TO_NOTE` generated programmatically from the existing `NOTE_TO_PAD_ID` table (never hand-duplicated) so the input and output mappings can't drift apart.
- **Task 5 result (real-hardware test):** LED byte protocol confirmed working as hypothesized — no correction needed. But the test also surfaced that one-shot-retrigger's original spec (overlapping concurrent instances) was wrong: the user's actual intent is "each press stops whatever's playing and restarts from the beginning, no overlap, single click plays once." This is a genuine spec error, not an implementation bug — Task 7 corrects it.
- **Task 7 fix:** unified `startOneShot` onto the same `activeNodes: Map<PadId, AudioBufferSourceNode>` toggle/loop already used, removing the now-unnecessary `activeOneShotCounts` overlap-tracking map entirely. The key subtlety: when cutting a node short intentionally (retrigger), its `onended` handler must be detached *before* calling `.stop()` — otherwise the cut would spuriously fire `padPlaybackEnded` and briefly flip `playing` to `false` in the store even though a new instance is about to start, a bug that would have been invisible in manual testing (LED would just flicker) but caught immediately by the "cutting short doesn't spuriously dispatch" unit test.
- epics.md FR4, Story 1.7's AC #1, and `ARCHITECTURE-SPINE.md` AD-4 were all corrected in place (with an amendment note, not a silent rewrite) to match, consistent with this project's established correction convention.
- All Tasks 1-7 now complete: 189/189 tests pass, lint clean, typecheck clean.

### File List

- `src/renderer/src/store/appStore.ts` (modified — `playing` field, mode-aware `padPressed`, new `padPlaybackEnded` action)
- `src/renderer/src/store/appStore.test.ts` (modified — updated pad-shape assertion, added playing/padPlaybackEnded tests)
- `src/renderer/src/audio/audioEngine.ts` (new)
- `src/renderer/src/audio/audioEngine.test.ts` (new)
- `src/renderer/src/midi/controllerProfile.ts` (modified — added `PAD_ID_TO_NOTE`)
- `src/renderer/src/midi/controllerProfile.test.ts` (modified — added `PAD_ID_TO_NOTE` tests)
- `src/renderer/src/midi/ledScheduler.ts` (new)
- `src/renderer/src/midi/ledScheduler.test.ts` (new)
- `src/renderer/src/midi/connection.ts` (modified — output port discovery, wires `setLedOutput`)
- `src/renderer/src/App.tsx` (modified — wires `initAudioEngine()`/`initLedScheduler()`)
- `_bmad-output/planning-artifacts/epics.md` (modified — FR4 and Story 1.7 AC #1 corrected for the one-shot-retrigger overlap amendment)
- `_bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/ARCHITECTURE-SPINE.md` (modified — AD-4 amended)

## Change Log

- 2026-07-03: Story 1.7 Tasks 1-4 and 6 implemented — per-pad audio playback engine (AD-4 signal chain, all 3 playback modes, constant-power crossfader) and LED central blink scheduler (output-port discovery, condition computation, byte-construction hypothesis) added, wired into `App.tsx`. 188/188 tests pass, lint/typecheck clean. Task 5's real-hardware LED verification is outstanding and blocks moving this story to `review`.
- 2026-07-03: Task 5 (real-hardware LED verification) passed — no byte-protocol correction needed. Real-hardware testing surfaced a genuine spec error: one-shot-retrigger's overlapping-instances design was wrong. Corrected FR4/AC1/AD-4 and the implementation (Task 7) to a single-tracked-node-per-pad, stop-then-replace model shared with toggle/loop. 189/189 tests pass, lint/typecheck clean. Story complete, moving to `review`.
