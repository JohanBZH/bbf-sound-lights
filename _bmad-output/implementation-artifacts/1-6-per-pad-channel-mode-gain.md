---
epic_num: 1
story_num: 6
story_key: 1-6-per-pad-channel-mode-gain
---

# Story 1.6: Per-Pad Channel, Playback Mode, and Gain Trim

Status: review

## Story

As a user,
I want to set each pad's channel, playback mode, and gain trim,
so that I can control how and where each sample plays. (FR3, FR4, FR5)

## Acceptance Criteria

1. **Given** a pad has a sample assigned, **when** the user opens that pad's configuration control in the UI, **then** they can set gain trim (a numeric/slider control) and playback mode (one-shot-retrigger / toggle-play-stop / loop — see FR4 for exact semantics: toggle-play-stop always restarts from the beginning on each play), and the store updates accordingly.
2. **Given** any pad (all 32 pads are deck-fixed per FR3, corrected in Story 1.4 — no pad has a user-configurable channel), **when** the user opens its configuration, **then** its channel (1 or 2) is shown as read-only information, never an editable control.

[Source: _bmad-output/planning-artifacts/epics.md#Story 1.6: Per-Pad Channel, Playback Mode, and Gain Trim]

## Scope Note (read first)

- **Channel is not stored state — it's derived.** Every `PadId` already encodes its deck (`deck1-*` vs `deck2-*`, per Story 1.3's `ControllerProfile`), so "channel" is a pure computation from the `PadId` string, not a new store field. Add a small helper (e.g. `getPadChannel(padId): 1 | 2`) rather than storing a redundant per-pad `channel` value that could drift out of sync with the ID itself.
- **Playback mode and gain trim ARE new store fields** (`playbackMode`, `gainTrim`), extending `PadState` the same way Story 1.5 added `filePath`/`sampleName`.
- **Gain trim range/default**: no exact range is locked by any FR/AD. This story picks `0..1` (default `1` = unity), matching the normalized `0..1` convention already used for `mixer.channel*.volume`/`eq*` (Story 1.3) — a judgment call, not a locked requirement; flag it to the user, trivial to widen to an above-unity boost range later if wanted.
- **Config UI reuses the existing pad-selection state** (Story 1.5's `selectedPadId`, lifted in `App.tsx`) rather than inventing a second selection mechanism. When a pad is selected (click), both the existing "click a file to assign" flow AND a new config panel (mode/gain/channel) apply to that same pad — no new interaction pattern, no conflict.
- **Default playback mode**: `'one-shot-retrigger'`, applied at `initialPads` construction time (Story 1.3's pattern), same as every other pad field defaulting to a neutral value before the user touches it.
- This story does not implement actual playback (Story 1.7) — `playbackMode`/`gainTrim` are configured and stored here, consumed by the audio engine later. Nothing audible changes as a result of this story.

## Tasks / Subtasks

- [x] Task 1: Channel-derivation helper (AC: #2)
  - [x] Add `getPadChannel(padId: PadId): 1 | 2` to `src/shared/types/padId.ts` (or a small adjacent util in the same file) — `padId.startsWith('deck1-') ? 1 : 2`. Pure function, fully covered by a unit test enumerating all 32 `ALL_PAD_IDS` and asserting the expected channel for each (regression guard matching the pattern already used in `controllerProfile.test.ts` for `ALL_PAD_IDS` coverage).
- [x] Task 2: Extend the store with playback mode and gain trim (AC: #1)
  - [x] Add `PlaybackMode = 'one-shot-retrigger' | 'toggle-play-stop' | 'loop'` type (in `src/shared/types/` — this is the kind of cross-cutting type Story 1.7's audio engine will also need, so it belongs in shared types now, not buried in a UI file).
  - [x] Extend `PadState` in `appStore.ts`: add `playbackMode: PlaybackMode` (default `'one-shot-retrigger'`) and `gainTrim: number` (default `1`), both added to `initialPads`.
  - [x] Add actions `setPlaybackMode(padId: PadId, mode: PlaybackMode): void` and `setGainTrim(padId: PadId, value: number): void`.
- [x] Task 3: Build the `PadConfigPanel` component (AC: #1, #2)
  - [x] Create `src/renderer/src/ui/PadConfigPanel.tsx`, accepting a `padId: PadId | null` prop (the current `selectedPadId`).
  - [x] When `padId` is `null`: render a lightweight placeholder ("Select a pad to configure") — no controls.
  - [x] When `padId` is set: render (a) the channel as read-only text (`Channel 1` / `Channel 2`, via `getPadChannel`), (b) a playback-mode selector (3 options, radio buttons) wired to `setPlaybackMode`, (c) a gain-trim slider (`<input type="range" min="0" max="1" step="0.01">`) wired to `setGainTrim`, showing the current numeric value alongside the slider.
  - [x] Style using the existing design tokens (`var(--color-primary)` etc.), matching the visual language already established by `FileBrowser`/`PadGrid`.
- [x] Task 4: Wire `PadConfigPanel` into `App.tsx` (AC: #1, #2)
  - [x] Render `<PadConfigPanel padId={selectedPadId} />` alongside the existing `FileBrowser`/`PadGrid` — reuses the `selectedPadId` state already lifted in Story 1.5, no new state needed in `App.tsx`.
- [x] Task 5: Tests (AC: all — AD-11/NFR6)
  - [x] Unit test for `getPadChannel`: all 32 `ALL_PAD_IDS` map to the correct channel (deck1 → 1, deck2 → 2).
  - [x] Unit tests for the new store actions (`setPlaybackMode`, `setGainTrim`) — same pattern as prior `appStore.test.ts` additions; includes a test that these actions don't clobber other pad fields (same class of bug fixed in Story 1.5 for `padPressed`/`padReleased` — verified by asserting `filePath`/`sampleName` survive a `setPlaybackMode`/`setGainTrim` call on an already-assigned pad).
  - [x] Component tests (jsdom) for `PadConfigPanel`: placeholder when `padId` is `null`; correct read-only channel text for deck1 vs deck2; no editable control renders for channel; radio selection calls `setPlaybackMode` with the right pad/value and preselects the pad's current mode; moving the gain slider calls `setGainTrim`.
  - [x] Playwright e2e: extended the existing no-page-errors pattern with a new test that selects a pad, asserts the config panel shows the correct channel, changes playback mode and gain trim via real UI interaction, and asserts no page errors (user-run, not yet executed by the user as of this writing).
- [x] Task 6: Final acceptance pass
  - [x] `npm run lint`, `npm run typecheck`, `npm test` clean (agent-run: 166/166 tests pass, 0 lint errors, 0 typecheck errors). `npm run dev` + `npm run test:e2e` still need to be run by the user (agent sandbox cannot launch the real Electron GUI).
  - [x] Update File List and Change Log.

## Dev Notes

- **Read before starting**: Story 1.5's Dev Agent Record — two real bugs to not reintroduce: (1) store actions must spread existing pad state (`...state.pads[padId]`) before overriding specific fields, never replace the whole `PadState` object (the exact bug already found and fixed for `padPressed`/`padReleased`; watch for the same pattern in `setPlaybackMode`/`setGainTrim`). (2) never use `vi.stubGlobal('window', {...window, ...})` in tests — it breaks RTL's `screen` queries; use `Object.defineProperty(window, 'api', {...})` (or whatever global is being stubbed) instead.
- AD-9: `PadId` already encodes deck ownership — Task 1 leans on this rather than introducing redundant per-pad channel storage.
- AD-3: store gets 2 new fields + 2 new actions on the existing `pads` slice — no second store, no new slice.
- FR4's exact playback-mode semantics (from `epics.md`, already locked): **one-shot-retrigger** — each press starts a new overlapping instance; **toggle-play-stop** — press to play, press again to stop, every play always restarts from the beginning (the underlying Web Audio node can't pause/resume); **loop** — press to arm continuous playback, press again to stop. This story only stores *which* mode is selected — Story 1.7 implements the actual node-lifecycle behavior per AD-4.
- **Agent sandbox constraint** (Stories 1.1-1.5): `npm run dev` and `npm run test:e2e` must be run by the user.

### Project Structure Notes

- New: `src/renderer/src/ui/PadConfigPanel.tsx` (+ test).
- Modified: `src/shared/types/padId.ts` (+ test, `getPadChannel`), a new or extended shared type file for `PlaybackMode`, `src/renderer/src/store/appStore.ts` (+ test), `src/renderer/src/App.tsx`.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 1.6: Per-Pad Channel, Playback Mode, and Gain Trim] — corrected 2026-07-03 to match Story 1.4's FR3 fix, see the file directly for the current wording
- [Source: _bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/ARCHITECTURE-SPINE.md#AD-9] — PadId invariant (channel derivation basis)
- [Source: _bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/ARCHITECTURE-SPINE.md#AD-3] — single store rule
- [Source: _bmad-output/implementation-artifacts/1-5-sample-assignment-file-browser.md#Dev Agent Record] — state-merge bugfix pattern, RTL window-stubbing bugfix pattern, `selectedPadId` lifted state to reuse

## Dev Agent Record

### Agent Model Used

Claude Sonnet 5 (claude-sonnet-5)

### Debug Log References

None — no runtime debugging needed; all tests passed on first correct implementation, following each red-then-green step in Tasks 1-3.

### Completion Notes List

- Confirmed via the `epics.md` correction (see Scope Note) that channel does not need to be stored state — implemented purely as a derived function (`getPadChannel`), avoiding a redundant/driftable store field.
- Gain trim range chosen as `0..1` (default `1`), matching the existing `mixer` slice's normalized-volume convention; flagged in the story's Scope Note as a judgment call, not a locked requirement — trivial to widen later if the user wants above-unity boost.
- Reused Story 1.5's `selectedPadId` lifted state for the config panel trigger rather than adding a second selection mechanism — clicking a pad now drives both the file-assignment flow and the config panel simultaneously, with no interaction conflict observed.
- Applied both bugfix patterns flagged from Story 1.5's Dev Agent Record: `setPlaybackMode`/`setGainTrim` spread existing pad state before overriding (verified by dedicated regression tests asserting `filePath`/`sampleName` survive both calls); test file uses `fireEvent.change` (not raw DOM event dispatch or `vi.stubGlobal`) for the controlled range-input test, since raw dispatch doesn't work against React's controlled-input value tracking.
- Extended the existing Playwright e2e spec (not yet run — requires the user, per the established sandbox constraint) rather than adding a new spec file, keeping one page-error-tracking harness for the whole app.
- No new dependencies added.

### File List

- `src/shared/types/padId.ts` (modified — added `getPadChannel`)
- `src/shared/types/padId.test.ts` (new)
- `src/shared/types/playbackMode.ts` (new — `PlaybackMode` type)
- `src/renderer/src/store/appStore.ts` (modified — `PadState.playbackMode`/`gainTrim`, `setPlaybackMode`/`setGainTrim` actions)
- `src/renderer/src/store/appStore.test.ts` (modified — updated pad-shape assertion, added action tests)
- `src/renderer/src/ui/PadConfigPanel.tsx` (new)
- `src/renderer/src/ui/PadConfigPanel.css` (new)
- `src/renderer/src/ui/PadConfigPanel.test.tsx` (new)
- `src/renderer/src/App.tsx` (modified — renders `PadConfigPanel`)
- `e2e/app.spec.ts` (modified — added config-panel interaction test)
- `_bmad-output/planning-artifacts/epics.md` (modified — corrected stale Story 1.6 AC)

## Change Log

- 2026-07-03: Story 1.6 implemented — read-only derived channel display, per-pad playback mode (3-way radio) and gain trim (slider) added to the store and a new `PadConfigPanel` UI component, wired into `App.tsx` via the existing pad-selection state. All new/existing tests pass (166/166); lint and typecheck clean. `npm run dev`/`npm run test:e2e` verification pending user run.
