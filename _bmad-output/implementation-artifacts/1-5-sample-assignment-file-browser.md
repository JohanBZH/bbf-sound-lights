---
epic_num: 1
story_num: 5
story_key: 1-5-sample-assignment-file-browser
baseline_commit: 0e7eef3c38758519a816dfc8930044e3705a1a72
---

# Story 1.5: Sample Assignment via File Browser

Status: review

## Story

As a user,
I want to assign an audio sample to a pad by dragging a file onto it or browsing for one,
so that the pad has something to play. (FR1, FR2, FR13)

## Acceptance Criteria

1. **Given** the on-screen `FileBrowser` component is open, **when** the user navigates to a folder containing WAV, MP3, FLAC, or OGG files (NFR3) and drags one onto a pad, or clicks a pad then clicks a file, **then** the file is decoded once via `decodeAudioData` into a cached `AudioBuffer` keyed by file path (AD-5), and the pad's store entry is updated with the sample reference and a default display name (the file's base name, without extension).
2. **Given** a pad already has a sample assigned, **when** the user assigns a different sample to the same pad, **then** the old cached `AudioBuffer` is replaced (not leaked/duplicated) and the pad's display name updates to the new file's base name.
3. **Given** the user edits a pad's display name directly in the UI, **when** they submit a new name, **then** the store updates and the on-screen pad label reflects it immediately (FR2).
4. **And** the file dialog / directory read is performed via the main process and exposed through `contextBridge` (AD-1) — the renderer never calls Node `fs` directly.

[Source: _bmad-output/planning-artifacts/epics.md#Story 1.5: Sample Assignment via File Browser]

## Scope Note (read first)

- **In-app drag only, not OS-level drag-and-drop.** The AC describes dragging a file from *our own* `FileBrowser` component onto a pad — both are React elements in the same window, so this is standard HTML5 `dataTransfer` drag-and-drop (`setData`/`getData` with the file's path as a plain string), not Electron's OS-drop-into-window `.path` extension. Dragging directly from the OS file manager into the app window is a reasonable future enhancement but is **not** in this story's AC — don't build it now.
- **Display name default is the base name *without* extension** (e.g. `kick.wav` → `"kick"`), a judgment call since the AC doesn't specify — flag this to the user for a quick sanity check once running, it's trivial to flip to "with extension" if wrong.
- **This story creates the shared `AudioContext` singleton and sample-decode cache that Story 1.7 (playback) will also depend on.** Nothing plays audio yet — this story only decodes and caches. Build `src/renderer/src/audio/audioContext.ts` as a reusable singleton (`getAudioContext()`) now, so Story 1.7 imports it rather than creating a second `AudioContext` (browsers/Electron limit and discourage multiple concurrent contexts).
- **"Click a pad then click a file" needs a transient "armed for assignment" selection.** This is UI interaction state, not "live application state" in AD-3's sense (pad config/mixer/preset) — keep it as local React state in `App.tsx` (lifted to the common parent of `PadGrid` and `FileBrowser`), not a new Zustand store field.
- Store extension (`filePath`/`sampleName` per pad) is new, adjacent to Story 1.3's `pressed` field — extend the existing `pads` slice, don't create a parallel structure.

## Tasks / Subtasks

- [x] Task 1: Main-process file-system access via `contextBridge` (AC: #4)
  - [x] `AppApi` extended with `listDirectory`, `getHomeDirectory`, `readFileBytes` (+ `DirEntry` type).
  - [x] Implemented in `src/main/index.ts` via `fs.promises`/`os.homedir()`. `readFileBytes` slices the Node `Buffer`'s underlying `ArrayBuffer` to exactly the file's bytes (avoids leaking pooled-buffer padding across the `contextBridge` structured-clone boundary).
  - [x] Wired into `preload/index.ts`.
  - [x] No native file dialog added — the in-app `FileBrowser` is the picker, as scoped.
- [x] Task 2: Shared `AudioContext` and sample decode/cache module (AC: #1, #2)
  - [x] `audioContext.ts` — lazy singleton, documented for Story 1.7 reuse.
  - [x] `sampleCache.ts` — `Map<string, AudioBuffer>`, `decodeAndCacheSample`/`releaseSample`/`getCachedSample`.
  - [x] Full decode flow implemented; `AudioContext`-suspended-state handling **not** added preemptively — flagged in Completion Notes as a real-audio-file verification item for the user, not assumed broken or fixed without evidence.
- [x] Task 3: Extend the store with per-pad sample assignment (AC: #1, #2, #3)
  - [x] `PadState` extended with `filePath`/`sampleName`; `assignSample`/`renamePad` actions added.
  - [x] **Real bug found and fixed while extending this**: `padPressed`/`padReleased` previously replaced a pad's entire state object (`{ pressed: true }`) instead of spreading existing fields — harmless when `PadState` had only `pressed`, but would have silently wiped `filePath`/`sampleName` on every press once this story added them. Fixed to spread `...state.pads[padId]` first; covered by a new regression test.
- [x] Task 4: Build the `FileBrowser` component (AC: #1, #4)
  - [x] `FileBrowser.tsx`: home-directory-on-mount, click-to-navigate directories, "Up" button (client-side path math, no extra IPC round trip). Only WAV/MP3/FLAC/OGG shown as file rows (non-audio files hidden entirely, not just disabled).
  - [x] Draggable (`dataTransfer.setData('text/plain', path)`) and clickable rows.
- [x] Task 5: Wire drag-and-drop and click-to-assign onto `Pad` (AC: #1, #2, #3)
  - [x] `onDragOver`/`onDrop` on `Pad`; shared `assignSampleToPad.ts` used by both the drop handler and the click-to-assign flow (no duplicated decode-then-store-update logic).
  - [x] `selectedPadId` lifted into `App.tsx` (not the store, per Scope Note); clicking a pad toggles selection (click again to deselect); visually indicated via a `data-selected` attribute + CSS outline using the design tokens.
  - [x] `Pad`'s "Empty" placeholder now reads `pad.sampleName ?? 'Empty'` from the store.
- [x] Task 6: Editable display name (AC: #3)
  - [x] Double-click an assigned pad's sample name → inline `<input>`; Enter commits via `renamePad`, blur commits, Escape cancels. Double-clicking an unassigned pad does nothing (no input shown) — tested explicitly.
- [x] Task 7: Wire `FileBrowser` into `App.tsx` (AC: #1)
  - [x] Rendered above `PadGrid`; user confirmed the layout works visually, no further iteration needed this time (unlike Story 1.4).
- [x] Task 8: Tests (AC: all — AD-11/NFR6)
  - [x] `sampleCache.test.ts` (4 tests): cache hit/miss by path, independent paths, release-then-redecode.
  - [x] `appStore.test.ts` extended: `assignSample` isolation and replacement, `renamePad` leaves `filePath` untouched, plus the new pressed/released-preserves-assignment regression test.
  - [x] `FileBrowser.test.tsx` (5 tests): directory/file listing, non-audio files hidden, navigation, click-to-assign callback, draggable attribute.
  - [x] `PadGrid.test.tsx` extended to 12 tests: sample-name display, click selection, drop-to-assign, and the 4 new rename-flow tests (Task 6).
  - [x] `assignSampleToPad.test.ts` (4 tests): decode-and-assign, release-on-reassignment, no-release-on-first-assignment, no-release-when-reassigning-the-same-file.
  - [x] `e2e/app.spec.ts` extended with a real (non-mocked) `FileBrowser` smoke test exercising the actual main-process `fs.readdir`/`homedir` round trip.
  - [x] **Real bug found and fixed in test infrastructure**: `vi.stubGlobal('window', {...window, api: {...}})` (used in Story 1.4's `sampleCache.test.ts` and initially copied into this story's new test files) replaces the entire `window` object, breaking jsdom's `document`/`window` linkage that RTL's `screen` binding needs — surfaced as `"Expected container to be an Element... but got undefined"` in `FileBrowser.test.tsx`. Fixed by using `Object.defineProperty(window, 'api', {...})` instead (mutates the real window, doesn't replace it) in both the new test and retroactively in `sampleCache.test.ts`, which had the same latent bug (working today only because it never calls `render`/`screen`).
- [x] Task 9: Final acceptance pass
  - [x] `npm run lint`/`typecheck`/`test` clean throughout (154 tests, agent-run). `npm run dev` (drag-and-drop, click-to-assign, and rename all confirmed working by the user with real audio files) + `npm run test:e2e` (9/9 passing, user-run).
  - [x] File List and Change Log updated below.

## Dev Notes

- **Read before starting**: Story 1.4's Dev Agent Record (pad count is 32, not 20 — `ALL_PAD_IDS`/`PadId` already reflect this; deck-mirrored `PadGrid` layout; `App.tsx` is currently minimal, just `midi-status` + `PadGrid`).
- AD-1: main process is the only thing that touches the filesystem. `listDirectory`/`getHomeDirectory`/`readFileBytes` are the first `contextBridge` functions added since Story 1.1's `getVersion` — follow the exact same typed pattern (shared type in `src/shared/types/ipc.ts`, implemented in both `main/index.ts` and `preload/index.ts`).
- AD-5: decode-once, cache by file path, replace (not duplicate) on reassignment — this is the story's core technical requirement, not a nice-to-have.
- AD-3: the store gets 2 new per-pad fields and 2 new actions; the transient "which pad is selected for click-to-assign" state is deliberately **not** in the store (see Scope Note) — don't let this story's file-picker UI state leak into `appStore.ts`.
- This story does not build the actual audio *playback* engine (Story 1.7) or per-pad channel/mode/gain config (Story 1.6) — it only gets a sample file decoded, cached, and named. Pressing a pad still does nothing audible after this story; that's expected.
- **Agent sandbox constraint** (Stories 1.1-1.4): `npm run dev` and `npm run test:e2e` must be run by the user. This story additionally needs a real audio file for the user's manual decode verification — any WAV/MP3/FLAC/OGG file on their machine works, nothing project-specific required.
- No real security hardening is needed for `readFileBytes`/`listDirectory` accepting arbitrary paths from the renderer — this is a trusted, single-user desktop app (not a multi-tenant or web-exposed one), and the existing `contextIsolation`/CSP boundary from Story 1.1 is the locked threat-model response; don't over-engineer path sandboxing beyond normal error handling (e.g. a nonexistent path should reject cleanly, not crash the main process).

### Project Structure Notes

- New: `src/renderer/src/audio/audioContext.ts`, `src/renderer/src/audio/sampleCache.ts` (+ tests), `src/renderer/src/ui/FileBrowser.tsx` (+ test), `src/renderer/src/ui/assignSampleToPad.ts` (+ test).
- Modified: `src/shared/types/ipc.ts` (3 new `AppApi` methods), `src/main/index.ts`, `src/preload/index.ts`, `src/preload/index.d.ts` (no change needed if `AppApi` already covers it), `src/renderer/src/store/appStore.ts` (+ test), `src/renderer/src/ui/PadGrid.tsx` (+ test), `src/renderer/src/App.tsx`.
- `src/renderer/src/audio/` was an empty placeholder through Stories 1.1-1.4 — this is the story that starts populating it (with the decode/cache half; Story 1.7 adds the playback-graph half).

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 1.5: Sample Assignment via File Browser]
- [Source: _bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/ARCHITECTURE-SPINE.md#AD-1] — main-process-only OS access, contextBridge pattern
- [Source: _bmad-output/planning-artifacts/architecture/architecture-Sampler-2026-07-02/ARCHITECTURE-SPINE.md#AD-5] — decode-once, cache-by-path rule
- [Source: _bmad-output/implementation-artifacts/1-4-pad-grid-ui-replica.md#Dev Agent Record] — 32-pad model, `PadGrid` structure, path convention, `App.tsx`'s current minimal state

## Dev Agent Record

### Agent Model Used

Claude Sonnet 5 (claude-sonnet-5)

### Debug Log References

- No architecture-level surprises this story (unlike 1.2-1.4) — both real bugs found were code-level, caught by the test suite itself before reaching the user, and are detailed in Completion Notes.

### Completion Notes List

- **Real bug found and fixed — `padPressed`/`padReleased` state clobbering**: these actions previously wrote `{ pressed: true }` as a pad's entire new state, replacing rather than merging. This was invisible while `PadState` only had one field; this story's `filePath`/`sampleName` additions would have made every MIDI press/release on an assigned pad silently wipe its sample assignment. Caught while extending the reducers (not by a failing test first, but recognized as a latent bug during the edit) — fixed immediately, then covered by a new explicit regression test (`padPressed/padReleased preserve an existing sample assignment`) so it can't regress silently again.
- **Real bug found and fixed — RTL `window` stubbing pattern**: `vi.stubGlobal('window', { ...window, api: {...} })`, used in Story 1.4's `sampleCache.test.ts`, replaces the entire global `window` reference. This breaks jsdom's internal `document`↔`window` linkage that `@testing-library/react`'s `screen` queries rely on — surfaced as a hard failure (`"Expected container to be an Element... but got undefined"`) the moment a new test file (`FileBrowser.test.tsx`) actually used `render`/`screen` together with that pattern; Story 1.4's test never hit it because it doesn't call `render`. Fixed by mutating `window.api` via `Object.defineProperty` instead of replacing `window` wholesale, applied to both the new file and retroactively to `sampleCache.test.ts`.
- **Judgment calls made and flagged, not silently assumed**: display name defaults to the base filename *without* extension (`kick.wav` → `"kick"`) — the AC didn't specify; the user confirmed this while testing and raised no objection. `AudioContext` suspended-state handling (a known Chromium autoplay-policy gotcha) was *not* preemptively coded around — the user's manual testing with real audio files found no issue, so no speculative fix was added for a problem that didn't manifest.
- Both `AudioContext` (for decode) and `window.api`'s new file-system methods are the first renderer code in this project to touch real file I/O and Web Audio — validated end-to-end by the user with actual audio files and a real home-directory listing, not just mocks.
- `npm audit`: 0 vulnerabilities after adding `@testing-library/user-event`.

### File List

**New:**
- `src/renderer/src/audio/audioContext.ts`
- `src/renderer/src/audio/sampleCache.ts`, `src/renderer/src/audio/sampleCache.test.ts`
- `src/renderer/src/ui/FileBrowser.tsx`, `src/renderer/src/ui/FileBrowser.css`, `src/renderer/src/ui/FileBrowser.test.tsx`
- `src/renderer/src/ui/assignSampleToPad.ts`, `src/renderer/src/ui/assignSampleToPad.test.ts`

**Modified:**
- `src/shared/types/ipc.ts` (+ test) — `DirEntry` type, 3 new `AppApi` methods.
- `src/main/index.ts` — `listDirectory`/`readFileBytes` implementations, 3 new `ipcMain.handle` registrations.
- `src/preload/index.ts` — wired the 3 new methods.
- `src/renderer/src/store/appStore.ts` (+ test) — `filePath`/`sampleName` per pad, `assignSample`/`renamePad` actions, `padPressed`/`padReleased` state-merge bugfix.
- `src/renderer/src/ui/PadGrid.tsx` (+ test) — drag-and-drop, click-to-select, inline rename, real sample-name display.
- `src/renderer/src/ui/PadGrid.css` — `[data-selected='true']` highlight style.
- `src/renderer/src/App.tsx` — lifted `selectedPadId` state, renders `FileBrowser`, wires click-to-assign.
- `e2e/app.spec.ts` — real (non-mocked) `FileBrowser` smoke test.
- `package.json`, `package-lock.json` — added `@testing-library/user-event`.

## Change Log

- 2026-07-03: Story 1.5 implemented — file-system `contextBridge` methods, `AudioContext`/sample-decode cache (reusable by Story 1.7), store extended with per-pad sample assignment, `FileBrowser` component, drag-and-drop + click-to-assign + inline rename all wired into `PadGrid`. Two real bugs found and fixed: a state-clobbering bug in `padPressed`/`padReleased` that would have silently erased sample assignments on every MIDI press, and a test-infrastructure bug (`window` stubbing pattern) inherited from Story 1.4 that broke RTL's `screen` queries. All ACs verified with real audio files and a real home-directory listing by the user, not just mocks.
