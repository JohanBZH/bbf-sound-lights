---
epic_num: 3
story_num: 3
story_key: 3-3-load-preset
---

# Story 3.3: Load a Saved Preset

Status: review

## Story

As a user,
I want to load a previously saved preset,
so that my pad mappings and mixer settings are restored exactly as I saved them. (FR15)

## Acceptance Criteria

1. **Given** at least one saved preset exists, **when** the user selects it in the `PresetManager` UI and confirms load, **then** the main process reads the JSON file via `readPreset`, and the renderer replaces the store's pad and channel/mixer state with the preset's contents — restoring sample assignments, names, channels, playback modes, gain trims, and channel/EQ/volume levels. **And** every sample referenced by the preset is (re-)decoded into the `AudioBuffer` cache (AD-5) as part of the load, not lazily on first trigger.
2. **Given** the preset references one or more sample files that no longer exist at their saved paths, **when** the preset is loaded, **then** every unaffected pad and setting in the preset loads normally, each affected pad loads with all its other settings intact but shows as unassigned (no sample, no cached buffer, LED off), and the app surfaces one user-visible alert listing the missing file path(s) — the load does not fail, crash, or block the rest of the preset from applying, and no exception propagates past the load action.

## Scope Note (read first)

- **Selection UI**: `PresetManager` (started in Story 3.2, save-only) gets a `<select>` populated from `listPresets()` (refreshed on mount and after a successful save) plus a "Load Preset" button. Story 3.4 replaces/extends this with a fuller manage-list UI — this story doesn't need to anticipate that, just needs a way to pick a name that already exists.
- **`applyPreset(preset)`**: a new pure-ish async function (`src/renderer/src/presets/applyPreset.ts`), following the exact pattern already established by `assignSampleToPad.ts` (imports `useAppStore` and `sampleCache` directly, not store-coupled via props). For every pad with a `filePath`, it attempts `decodeAndCacheSample(filePath)`; on failure (missing file — `readFileBytes` rejects with ENOENT through the IPC boundary), that pad's `filePath`/`sampleName` are nulled in what gets committed to the store, its other fields (`playbackMode`, `gainTrim`) are kept as saved. Returns the list of missing file paths (empty if none) — callers decide how to surface that (this story's `PresetManager` uses `window.alert`, consistent with Story 3.2's `window.confirm` placeholder-UX choice).
- **New store action `loadPreset`**: since `Preset.pads` already covers all 32 `PadId`s (a full map, not partial), this is a full replace of `pads` and `mixer` in one `set()` call — not a per-pad merge like `assignSample`. `pressed`/`playing` are reset to `false` on every pad during load (a freshly loaded preset has nothing "currently pressed" or "currently playing" — those are live-session states, never part of what was saved, per Story 3.2's `buildPresetFromState`).
- **AD-5 compliance**: decoding happens explicitly during load (via `applyPreset`'s `decodeAndCacheSample` calls), not deferred to first trigger — this is exactly what AC #1 asks for and what Story 1.4/1.5's cache-by-path design already supports without modification.
- **Old cached buffers for pads that get reassigned/cleared by the load** are not explicitly released in this story — `sampleCache`'s cache is keyed by file path and shared across pads, so a stale entry for a path no pad references anymore is just unused memory, not a correctness bug; a cache-eviction pass is a reasonable future cleanup but out of scope here (flagging, not blocking).

## Tasks / Subtasks

- [x] Task 1: `loadPreset` store action (AC: #1)
  - [x] Add `loadPreset(pads: Record<PadId, PresetPadEntry>, mixer: MixerState): void` to `appStore.ts` — replaces `state.pads` (each entry spread from the given `PresetPadEntry` plus `pressed: false, playing: false`) and `state.mixer` wholesale in one `set()`.
  - [x] Unit tests: loading a preset restores every pad's `filePath`/`sampleName`/`playbackMode`/`gainTrim` and the full `mixer` shape; a pad that was `pressed`/`playing` before the load ends up `false`/`false` after.
- [x] Task 2: `applyPreset` — decode + missing-file handling (AC: #1, #2)
  - [x] Create `src/renderer/src/presets/applyPreset.ts`: `applyPreset(preset: Preset): Promise<string[]>` (returns missing file paths). For each `ALL_PAD_IDS` entry with a `filePath`, try `decodeAndCacheSample`; on failure, null that pad's `filePath`/`sampleName` in what's committed and record the path as missing. Calls the new `loadPreset` store action once, after resolving every pad (not per-pad, so partial/interleaved UI updates don't happen mid-load).
  - [x] Unit tests (mocked `../audio/sampleCache`): all-samples-found case commits the preset as-is and returns `[]`; a mix of found/missing samples commits found pads normally, nulls the missing ones' `filePath`/`sampleName` while preserving their `playbackMode`/`gainTrim`, and returns exactly the missing paths; an all-missing case still commits every other (non-sample) setting and doesn't throw; a pad with no `filePath` never calls `decodeAndCacheSample`.
- [x] Task 3: `PresetManager` load UI (AC: #1, #2)
  - [x] Extended `PresetManager.tsx`: fetches `listPresets()` on mount (and after a successful save) into a `<select>`; a "Load Preset" button calls `window.api.readPreset(selected)`, then `applyPreset(preset)`, then `window.alert(...)` exactly once if the returned missing-paths array is non-empty, listing them.
- [x] Task 4: Tests (AC: all)
  - [x] Component test (mocking `../presets/applyPreset`): selecting a preset name and clicking Load calls `readPreset` with that name and `applyPreset` with the loaded preset; when `applyPreset` resolves with missing paths, `window.alert` is called exactly once with a message naming them; when it resolves empty, `window.alert` is not called; the selector lists every name `listPresets()` returns.
  - [x] Added a real e2e test for the load button's real IPC round trip (no crash / no page errors).
- [x] Task 5: Final acceptance pass
  - [x] `npm run lint`, `npm run typecheck`, `npm test` clean (agent-run: 227/227 tests). `npm run dev` (save a preset with a sample assigned, reassign/clear that pad, then load the preset back and confirm the pad and mixer settings are restored; then manually move/delete a sample file a saved preset references and load it again, confirming the one alert appears and the rest of the preset still applies) (user-run, pending).
  - [x] Update File List, Change Log, Status.

## Dev Notes

- AD-3: `loadPreset` is a normal named store action, called only from `PresetManager`/`applyPreset` — no new exception to AD-3's rules.
- AD-5: decode happens eagerly during load, per AC #1 — reuses `decodeAndCacheSample`, no new decode path.
- Reuses Story 3.1's `Preset` type and Story 3.2's `buildPresetFromState`/`PresetManager` — extends, doesn't replace.

### Project Structure Notes

- New: `src/renderer/src/presets/applyPreset.ts` (+ test).
- Modified: `src/renderer/src/store/appStore.ts` (+ test), `src/renderer/src/ui/PresetManager.tsx` (+ test).

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 3.3: Load a Saved Preset]
- [Source: ARCHITECTURE-SPINE.md#AD-3, AD-5, AD-6]
- [Source: 3-2-save-preset.md] — `PresetManager`/`buildPresetFromState`/`Preset` this story builds on

## Dev Agent Record

### Agent Model Used

Claude Sonnet 5 (claude-sonnet-5)

### Debug Log References

Fixed a lint failure (`react-hooks/set-state-in-effect`) caught after implementation: calling a named async helper function (which itself called two `setState`s) from inside `useEffect`'s body tripped this rule, even though the actual state updates happened inside a resolved-promise callback, not synchronously. Fixed by inlining the fetch-then-setState directly as `window.api.listPresets().then((names) => { ...two setStates... })` in the effect body, matching the exact idiom `SampleLibrary.tsx` already uses (`window.api.getImportedFiles().then(setFiles)`) — apparently the lint rule's static analysis treats an inline promise-chain differently from a named function call, even when semantically identical. Also fixed a `tsc` error in `appStore.test.ts`: `Object.fromEntries(...)` infers `{[k: string]: T}`, not `Record<PadId, T>`, so the new `loadPreset` test needed an explicit cast, same pattern already used for `initialPads` in `appStore.ts` itself.

### Completion Notes List

- `loadPreset` is a full replace (`pads` and `mixer` wholesale), not a per-pad merge like `assignSample` — justified because `Preset.pads` already covers all 32 `PadId`s, so there's nothing partial to merge; every pad's `pressed`/`playing` reset to `false` since a freshly loaded preset never has anything "currently pressed/playing" (those are live-session states, never part of what Story 3.2's `buildPresetFromState` saves).
- `applyPreset` resolves all 32 pads' decode attempts concurrently (`Promise.all`) then commits once via a single `loadPreset` call — avoids interleaved/partial UI state mid-load, and avoids 32 separate store updates for one logical operation.
- Missing-sample handling: a failed `decodeAndCacheSample` (e.g. `ENOENT` from `readFileBytes`) nulls only that pad's `filePath`/`sampleName` in what gets committed, keeping `playbackMode`/`gainTrim` from the preset intact, and the path is collected for a single `window.alert` — never a per-pad silent indicator, never a thrown exception that would abort the rest of the load, satisfying AC #2 exactly.
- Did not add explicit cache eviction for samples orphaned by a load (a pad reassigned/cleared whose old cached buffer is now unreferenced) — flagged in the Scope Note as unused-memory, not a correctness issue, and out of scope for this story.
- All tests pass: 227/227, lint/typecheck clean.

### File List

- `src/renderer/src/store/appStore.ts` (modified — added `loadPreset` action)
- `src/renderer/src/store/appStore.test.ts` (modified — added `loadPreset` test)
- `src/renderer/src/presets/applyPreset.ts` (new)
- `src/renderer/src/presets/applyPreset.test.ts` (new)
- `src/renderer/src/ui/PresetManager.tsx` (modified — added load `<select>` + Load Preset button)
- `src/renderer/src/ui/PresetManager.test.tsx` (modified — added load-flow tests)
- `e2e/app.spec.ts` (modified — added a real load-flow e2e test)

## Change Log

- 2026-07-04: Story 3.3 implemented — `PresetManager` now supports loading a saved preset: reads it via the real `readPreset` IPC, decodes every referenced sample eagerly (AD-5) via the new `applyPreset` helper, commits everything through a new `loadPreset` store action, and surfaces exactly one alert if any referenced samples are missing (a missing sample never aborts the rest of the load). 227/227 tests pass, lint/typecheck clean. Status: review.
