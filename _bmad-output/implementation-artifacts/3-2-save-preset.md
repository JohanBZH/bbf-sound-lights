---
epic_num: 3
story_num: 2
story_key: 3-2-save-preset
---

# Story 3.2: Save Current Configuration as a Named Preset

Status: review

## Story

As a user,
I want to save my current pad mappings and mixer settings under a name I choose,
so that I can come back to this setup later. (FR14)

## Acceptance Criteria

1. **Given** the user has assigned samples, playback modes, channel/gain settings on pads, and mixer levels, **when** they choose "Save Preset" in the `PresetManager` UI and enter a name, **then** the renderer builds a `Preset` object (Story 3.1's type) from the current store state and calls the `writePreset` `contextBridge` function. **And** the main process writes it to `app.getPath('userData')/presets/<name>.json` — the renderer never writes the file directly.
2. **Given** a preset with that name already exists, **when** the user confirms overwrite, **then** the existing file is replaced. It must not silently clobber without any confirmation.

## Scope Note (read first)

- This story introduces the first version of a `PresetManager` component — a minimal name-input + Save button for now. Stories 3.3 (load) and 3.4 (list/delete) extend this same component; it is not rebuilt from scratch each time.
- **Confirmation mechanism**: `window.confirm()` — available in the Electron renderer like any browser context, zero new dependencies, trivially testable by mocking `window.confirm`. Not the prettiest UX, but satisfies AC #2's "must not silently clobber" requirement cheaply; a nicer in-app modal can replace it later without changing the underlying save logic.
- **`buildPresetFromState`** is a pure function (`pads`, `mixer` in, `Preset` out) separated from the component so it's unit-testable in isolation — mirrors the `assignSampleToPad`/store-action-adjacent-helper pattern already used elsewhere in this codebase (e.g. `assignSampleToPad.ts`).
- The renderer checks for an existing name via `listPresets()` (already built in Story 3.1) before writing — not via catching a write failure, since `writePreset` always succeeds (it's just a file write, AD-6) and would silently overwrite without ever giving the renderer a chance to ask first.

## Tasks / Subtasks

- [x] Task 1: `buildPresetFromState` pure function (AC: #1)
  - [x] Create `src/renderer/src/presets/buildPresetFromState.ts`: `(pads: Record<PadId, PadState>, mixer: MixerState) => Preset` — maps each `PadState` to a `PresetPadEntry` (`filePath`, `sampleName`, `playbackMode`, `gainTrim` only — drops `pressed`/`playing`), and copies `mixer` as-is (its shape already matches `PresetMixerState`).
  - [x] Unit test: given a store-shaped `pads`/`mixer` fixture with some `pressed`/`playing` values set to `true`, the resulting `Preset` has neither field present on any pad entry, and all other fields match.
- [x] Task 2: `PresetManager` component — save-only for now (AC: #1, #2)
  - [x] Create `src/renderer/src/ui/PresetManager.tsx`: a name `<input>` + "Save Preset" `Button`. On save: call `window.api.listPresets()`; if the entered name is already in that list, `window.confirm(...)` before proceeding — if the user declines, do nothing; otherwise (new name, or confirmed overwrite) build the preset via `buildPresetFromState` from the current store state and call `window.api.writePreset(name, preset)`.
  - [x] Style with Tailwind utilities per the current design direction.
- [x] Task 3: Wire into `App.tsx` (AC: #1, #2)
  - [x] Render `<PresetManager />` near `SampleLibrary`.
- [x] Task 4: Tests (AC: all)
  - [x] Component test: entering a new name and clicking Save calls `writePreset` with the built preset, no confirm dialog shown; entering a name that already exists (per a mocked `listPresets`) shows a confirm dialog — declining skips `writePreset`, confirming calls it; empty name does not call `writePreset`.
  - [x] Added a real e2e test (fresh name each run to sidestep the native confirm-dialog interaction) exercising the real save → `listPresets` round trip through actual IPC/disk.
- [x] Task 5: Final acceptance pass
  - [x] `npm run lint`, `npm run typecheck`, `npm test` clean (agent-run: 219/219 tests). `npm run dev` (save a preset with a new name, confirm the JSON file appears under the app's userData/presets folder with the right content; save again under the same name, confirm the overwrite prompt appears) (user-run, pending).
  - [x] Update File List, Change Log, Status.

## Dev Notes

- AD-6: renderer never writes the preset file directly — only ever through `writePreset` (already real, not stubbed, since Story 3.1).
- Reuses Story 3.1's exact `Preset` type — do not redefine or duplicate its shape here.

### Project Structure Notes

- New: `src/renderer/src/presets/buildPresetFromState.ts` (+ test), `src/renderer/src/ui/PresetManager.tsx` (+ test).
- Modified: `src/renderer/src/App.tsx`.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 3.2: Save Current Configuration as a Named Preset]
- [Source: ARCHITECTURE-SPINE.md#AD-6]
- [Source: 3-1-define-shared-preset-type.md] — the `Preset` type and real `writePreset`/`listPresets` plumbing this story consumes

## Dev Agent Record

### Agent Model Used

Claude Sonnet 5 (claude-sonnet-5)

### Debug Log References

None — all tests passed following each red-then-green step.

### Completion Notes List

- `buildPresetFromState` kept as a standalone pure function rather than inlined in `PresetManager` — testable without rendering, and reusable if a future story needs to build a preset object outside this specific component.
- Confirmation handled via native `window.confirm()` rather than a custom modal — zero new dependencies, trivially mockable in tests, satisfies AC #2's "must not silently clobber" requirement. Flagged as a UX placeholder that can be swapped for a nicer in-app dialog later without touching the underlying save logic.
- Existing-name detection goes through `listPresets()` before writing, not by inspecting a `writePreset` failure — `writePreset` always succeeds (it's just a file write) and would silently overwrite without ever giving the renderer a chance to ask first.
- e2e test uses a timestamped preset name each run specifically to avoid needing to drive Electron's native confirm-dialog (Chromium's `window.confirm` surfaces as an OS-level dialog Playwright would need separate `page.on('dialog', ...)` handling for) — kept the e2e test focused on the real save→list round trip instead.
- All tests pass: 219/219, lint/typecheck clean.

### File List

- `src/renderer/src/presets/buildPresetFromState.ts` (new)
- `src/renderer/src/presets/buildPresetFromState.test.ts` (new)
- `src/renderer/src/ui/PresetManager.tsx` (new)
- `src/renderer/src/ui/PresetManager.test.tsx` (new)
- `src/renderer/src/App.tsx` (modified — renders `PresetManager`)
- `e2e/app.spec.ts` (modified — added real save→list round-trip e2e test)

## Change Log

- 2026-07-04: Story 3.2 implemented — `PresetManager` (save-only for now) added, building a `Preset` from current store state via `buildPresetFromState` and writing it through the real `writePreset` IPC, with a `window.confirm` guard against silent overwrite. 219/219 tests pass, lint/typecheck clean. Status: review.
