---
epic_num: 3
story_num: 4
story_key: 3-4-manage-presets
---

# Story 3.4: Manage Multiple Named Presets

Status: review

## Story

As a user,
I want to see all my saved presets and delete ones I no longer need,
so that I can keep my preset list organized. (FR16)

## Acceptance Criteria

1. **Given** zero or more presets exist under the presets directory, **when** the `PresetManager` UI opens, **then** it lists every saved preset by name (via `listPresets`), with an empty state shown when none exist.
2. **Given** the user selects a preset and chooses delete, **when** they confirm, **then** the main process removes that preset's JSON file and the UI's list updates to no longer show it. **And** deleting a preset never affects the currently loaded/live pad and mixer state in the store — only the persisted file.

## Scope Note (read first)

- Story 3.3's `<select>` dropdown technically enumerates preset names, but AC #1 wants a real visible list with an explicit empty state — a `<select>` with zero `<option>`s doesn't visibly communicate "no presets yet" the way a list with placeholder text does. This story replaces the `<select>` with a visible `<ul>` of clickable preset-name rows (click to select, selected row highlighted), showing "No saved presets yet" when the list is empty. Load/Delete both act on whichever name is currently selected.
- **Delete confirmation**: `window.confirm()`, consistent with Story 3.2's overwrite-confirmation choice — same reasoning, same easy test-mockability.
- **New IPC**: `deletePreset(name): Promise<void>`, following the exact same directory-parameterized-pure-function-in-`presetStore.ts` pattern as `writePreset`/`readPreset`/`listPresets` (Story 3.1).
- Deleting only ever touches the persisted file — it must never call `loadPreset` or any other store action, since AC #2 explicitly requires the live session to be unaffected by deleting an unrelated (or even the currently-loaded) preset's file.

## Tasks / Subtasks

- [x] Task 1: `deletePreset` in `presetStore.ts` + IPC (AC: #2)
  - [x] Add `deletePreset(presetsDir: string, name: string): Promise<void>` to `src/main/presetStore.ts` (`fs.unlink` the preset's JSON file; tolerate `ENOENT` as a no-op, same defensive pattern as `readPreset`/`listPresets` — deleting something already gone isn't an error).
  - [x] Register `ipcMain.handle('preset:delete', ...)` in `index.ts`, supplying the real presets directory. Extend `AppApi` with `deletePreset(name: string): Promise<void>` and wire it in `preload/index.ts`.
  - [x] Unit test (extends `presetStore.test.ts`'s temp-dir pattern): deleting an existing preset removes it from a subsequent `listPresets()`; deleting a name that never existed does not throw; deleting from a never-created directory does not throw.
- [x] Task 2: `PresetManager` — visible list + delete (AC: #1, #2)
  - [x] Replaced the `<select>` with a `<ul>` of preset-name rows (each a clickable `<li>`, `data-testid="preset-row-<name>"`, highlighted when selected) — reuses the existing `presetNames`/`selectedPreset` state and the mount/refresh-after-save logic from Story 3.3 (`selectedPreset` changed from `string` to `string | null` to represent "nothing selected" distinctly from an empty-string name).
  - [x] Shows "No saved presets yet" text when `presetNames.length === 0`.
  - [x] Added a "Delete Preset" button (disabled when nothing is selected): `window.confirm(...)`; on confirm, calls `window.api.deletePreset(selectedPreset)`, then refreshes the list (clearing the selection since `refreshPresetNames` already drops any selection no longer present in the list).
- [x] Task 3: Tests (AC: all)
  - [x] Component tests: empty-state text shown when `listPresets` resolves `[]`; every returned name renders as a row; clicking a row selects it (Load/Delete act on it); Delete without confirmation (declined) does not call `deletePreset`; Delete confirmed calls `deletePreset` with the right name and the row disappears after the list refreshes; deleting does not touch the live store state (`pads`/`mixer` references unchanged).
  - [x] Added real e2e tests: loading via the new row-click UI (no crash), and a full save→select→delete-with-real-native-confirm-dialog→row-disappears round trip (Playwright's `page.on('dialog', ...)` accepts Electron's native `window.confirm`).
- [x] Task 4: Final acceptance pass
  - [x] `npm run lint`, `npm run typecheck`, `npm test` clean (agent-run: 234/234 tests). `npm run dev` (save a couple of presets, confirm both appear in the list; delete one, confirm it disappears and the file is gone from disk, and that the currently-loaded pad/mixer state on screen is untouched by the delete) (user-run, pending).
  - [x] Update File List, Change Log, Status. **This closes Epic 3.**

## Dev Notes

- AD-6: `deletePreset` only ever removes the file — no store interaction, per AC #2.
- Reuses Story 3.1's `presetStore.ts` pattern (directory-parameterized, real temp-dir unit tests, no Electron dependency) and Story 3.2/3.3's `PresetManager`/`Preset` — extends, doesn't replace.

### Project Structure Notes

- Modified: `src/main/presetStore.ts` (+ test), `src/main/index.ts`, `src/shared/types/ipc.ts` (+ test), `src/preload/index.ts`, `src/renderer/src/ui/PresetManager.tsx` (+ test).

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 3.4: Manage Multiple Named Presets]
- [Source: ARCHITECTURE-SPINE.md#AD-6]
- [Source: 3-1-define-shared-preset-type.md, 3-2-save-preset.md, 3-3-load-preset.md] — `presetStore.ts`/`PresetManager`/`Preset` this story extends

## Dev Agent Record

### Agent Model Used

Claude Sonnet 5 (claude-sonnet-5)

### Debug Log References

None — all tests passed following each red-then-green step.

### Completion Notes List

- Replaced the `<select>` from Story 3.3 with a visible `<ul>` of clickable rows — a `<select>` with zero options doesn't communicate "no presets" the way explicit empty-state text does, and AC #1 explicitly asks for a visible list, not just an enumerable one.
- `selectedPreset` changed from `string` (empty string = "nothing selected") to `string | null`, since an empty string is a fragile stand-in for "no selection" the moment a preset could theoretically be named `""` — `null` is unambiguous.
- Delete confirmation uses the same `window.confirm()` placeholder-UX pattern as Story 3.2's save-overwrite confirmation, for consistency and because it was already established as an acceptable interim choice.
- `deletePreset` in `presetStore.ts` never touches the Zustand store — verified by a dedicated test asserting `pads`/`mixer` object references are unchanged after a delete, not just their values, satisfying AC #2's "never affects the currently loaded/live state" requirement precisely.
- e2e test for delete uses Playwright's `page.on('dialog', ...)` to accept Electron's real native `window.confirm()` dialog — the first story in this session to actually drive that dialog type in e2e rather than sidestepping it with a fresh/never-colliding name (Story 3.2's save e2e test avoided it; this one needed a real delete, so it engages with the confirm dialog directly).
- All tests pass: 234/234, lint/typecheck clean.
- **Epic 3 (Preset Management) is now complete**: define → save → load → manage, all built on the one `Preset` type from Story 3.1, all going through real (never stubbed) main-process persistence.

### File List

- `src/main/presetStore.ts` (modified — added `deletePreset`)
- `src/main/presetStore.test.ts` (modified — added `deletePreset` tests)
- `src/main/index.ts` (modified — registered `preset:delete` IPC handler)
- `src/shared/types/ipc.ts` (modified — added `deletePreset` to `AppApi`)
- `src/shared/types/ipc.test.ts` (modified — added fixture coverage)
- `src/preload/index.ts` (modified — wired `deletePreset`)
- `src/renderer/src/ui/PresetManager.tsx` (modified — replaced `<select>` with a row list, added Delete Preset)
- `src/renderer/src/ui/PresetManager.test.tsx` (modified — rewrote list/load tests for rows, added delete-flow tests)
- `e2e/app.spec.ts` (modified — updated load test for row UI, added a real delete round-trip test)

## Change Log

- 2026-07-04: Story 3.4 implemented — `PresetManager` now shows a real visible list of saved presets (with an empty state) and supports deleting a selected one, confirmed via `window.confirm`, through a new `deletePreset` IPC/`presetStore.ts` function that never touches live store state. 234/234 tests pass, lint/typecheck clean. Status: review. **Epic 3 (Preset Management) complete.**
