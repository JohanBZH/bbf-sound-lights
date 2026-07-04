---
epic_num: 3
story_num: 1
story_key: 3-1-define-shared-preset-type
---

# Story 3.1: Define the Shared Preset Type

Status: review

## Story

As a developer,
I want a single shared `Preset` type authored and landed before any save/load code exists,
so that the save and load stories can't independently invent incompatible shapes, per AD-6's blocking-prerequisite rule.

## Acceptance Criteria

1. **Given** the locked contents a preset must capture — full pad mapping (sample reference, name, channel, playback mode, gain trim, per FR1-FR5), and channel/gain/EQ/volume defaults (per FR8-FR10), **when** `src/shared/types/preset.ts` is authored, **then** it exports one `Preset` type covering all of the above, keyed by the `PadId` type from AD-9 (never a raw note number or array index), and the main-process `contextBridge` read/write API (AD-6) is typed against this exact shape.
2. **And** no save or load story code exists yet — this story only lands the type and the (empty, stubbed) read/write contextBridge functions (`readPreset`, `writePreset`, `listPresets`), proven with a round-trip unit/integration test against a throwaway fixture, not real UI.

## Scope Note (read first)

- **Channel is not stored in the preset**, same reasoning as AD-9/Story 1.6: it's derivable from `PadId`, storing it would be redundant and a drift risk. "Channel" from AC #1's phrasing is satisfied by the preset being keyed by `PadId`, from which channel is always derivable via `getPadChannel`.
- **`pressed`/`playing` are NOT part of the preset** — they're transient live-playback state (Story 1.7), not saved configuration. Only `filePath`, `sampleName`, `playbackMode`, `gainTrim` per pad are persisted, matching exactly what Story 3.3 will need to restore.
- **Preset name is NOT a field inside the `Preset` object itself** — the filename (`<name>.json`) is the name, per AD-6's `app.getPath('userData')/presets/<name>.json` rule. Storing name redundantly inside the JSON risks the file and its internal name silently diverging (e.g. after a manual rename). `writePreset`/`readPreset`/`listPresets` all take/return the name separately from the `Preset` payload.
- **Testability without a running Electron app**: `app.getPath('userData')` only works inside a running Electron main process, which Vitest can't provide. So the actual read/write/list logic is written as pure functions parameterized by a `presetsDir: string` argument — trivially unit-testable against a real temp directory (`fs.mkdtemp` + `os.tmpdir()`) with no Electron dependency. The `ipcMain.handle` registration is the only place that supplies the real `join(app.getPath('userData'), 'presets')` value, and is not itself unit tested (consistent with this codebase's established pattern of trusting thin IPC-registration glue to e2e, per Story 1.5/Story 3's main-process precedent).
- This story lands the type + stubbed-but-real read/write/list plumbing only. No `PresetManager` UI, no wiring into `App.tsx`, no store integration — that's Stories 3.2-3.4.

## Tasks / Subtasks

- [x] Task 1: `Preset` shared type (AC: #1)
  - [x] Create `src/shared/types/preset.ts`: `PresetPadEntry { filePath: string | null; sampleName: string | null; playbackMode: PlaybackMode; gainTrim: number }`, `PresetMixerState` (mirrors `MixerState`'s shape: `channel1`/`channel2` each `{volume, eqHigh, eqMid, eqLow}`, `crossfader`), and `Preset { pads: Record<PadId, PresetPadEntry>; mixer: PresetMixerState }`.
  - [x] Unit test: a `Preset` object satisfying the type covers all 32 `ALL_PAD_IDS` and the full mixer shape (a compile-time + minimal runtime shape check, matching the pattern already used in `ipc.test.ts` for `AppApi`).
- [x] Task 2: Main-process preset read/write/list (pure, directory-parameterized) (AC: #2)
  - [x] Created `src/main/presetStore.ts` (separate module, not colocated in `index.ts`, specifically so it's importable and unit-testable without Electron): `writePreset(presetsDir, name, preset)`, `readPreset(presetsDir, name)` (returns `null` on missing file), `listPresets(presetsDir)` (returns names without `.json`, empty array if the directory doesn't exist).
  - [x] Registered `ipcMain.handle('preset:write' | 'preset:read' | 'preset:list', ...)` in `index.ts`, each supplying `join(app.getPath('userData'), 'presets')`.
  - [x] Extended `AppApi` with `writePreset`/`readPreset`/`listPresets`, wired in `src/preload/index.ts`.
- [x] Task 3: Round-trip test against a throwaway fixture (AC: #2)
  - [x] `src/main/presetStore.test.ts`: `fs.mkdtemp(join(os.tmpdir(), ...))`-backed round trip (write then read, deep-equal); `readPreset` returns `null` both for a never-written name and for a nonexistent directory; `listPresets` empty-directory and reflects-writes cases; `writePreset` overwrite case.
- [x] Task 4: Final acceptance pass
  - [x] `npm run lint`, `npm run typecheck`, `npm test` clean (agent-run: 213/213 tests). No `npm run dev`/e2e change needed — nothing user-visible changes in this story.
  - [x] Update File List, Change Log, Status.

## Dev Notes

- AD-6: presets are JSON under `app.getPath('userData')/presets/*.json`, read/written only by the main process — this story is what actually lands that rule in code for the first time.
- AD-9: `Preset.pads` is keyed by `PadId`, never a raw note number or array index.
- This is the **blocking prerequisite** AD-6 calls for: Stories 3.2 (save) and 3.3 (load) must both import and use this exact `Preset` type — neither may define its own shape.

### Project Structure Notes

- New: `src/shared/types/preset.ts` (+ test).
- Modified: `src/main/index.ts` (+ round-trip test, likely a new `src/main/presetStore.test.ts` if the read/write/list functions are extracted to their own module — cleaner for testing pure functions than reaching into `index.ts`), `src/shared/types/ipc.ts` (+ test), `src/preload/index.ts`.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 3.1: Define the Shared Preset Type]
- [Source: ARCHITECTURE-SPINE.md#AD-6, AD-9]

## Dev Agent Record

### Agent Model Used

Claude Sonnet 5 (claude-sonnet-5)

### Debug Log References

None — all tests passed following each red-then-green step.

### Completion Notes List

- Extracted preset read/write/list into their own `src/main/presetStore.ts` module (not colocated in `index.ts`) specifically so the AC's demand for "a round-trip unit/integration test against a throwaway fixture" could be satisfied with a real Vitest unit test against a temp directory, with no Electron/`app.getPath` dependency — the functions are directory-parameterized, and `index.ts`'s `ipcMain.handle` registrations are the only place that supply the real `app.getPath('userData')/presets` path.
- Confirmed `channel` is correctly excluded from `PresetPadEntry` (derivable from `PadId` per AD-9, same reasoning as Story 1.6's `getPadChannel`) and `pressed`/`playing` are excluded too (transient live-playback state, not configuration).
- Preset name intentionally lives only as the filename, never duplicated inside the JSON payload, to avoid the file and an internal `name` field silently diverging after a manual rename.
- This story lands only the type + plumbing, per its Scope Note — no `PresetManager` UI, no store integration. That's Stories 3.2-3.4, which must now use this exact `Preset` type per AD-6's blocking-prerequisite rule.
- All tests pass: 213/213, lint/typecheck clean.

### File List

- `src/shared/types/preset.ts` (new)
- `src/shared/types/preset.test.ts` (new)
- `src/main/presetStore.ts` (new)
- `src/main/presetStore.test.ts` (new)
- `src/shared/types/ipc.ts` (modified — added `writePreset`/`readPreset`/`listPresets` to `AppApi`)
- `src/shared/types/ipc.test.ts` (modified — added fixture coverage)
- `src/main/index.ts` (modified — registered `preset:write`/`preset:read`/`preset:list` IPC handlers)
- `src/preload/index.ts` (modified — wired the 3 new `AppApi` methods)

## Change Log

- 2026-07-04: Story 3.1 implemented — `Preset` shared type landed, plus real (not stubbed) directory-parameterized read/write/list plumbing in `presetStore.ts`, wired through `ipcMain`/`contextBridge`. No UI yet. 213/213 tests pass, lint/typecheck clean. Status: review. This unblocks Stories 3.2-3.4 per AD-6.
