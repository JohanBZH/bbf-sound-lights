---
epic_num: 2
story_num: 3
story_key: 2-3-crossfader-balance-control
---

# Story 2.3: Crossfader Balance Control

Status: review

## Story

As a user,
I want the physical crossfader to balance channel 1 against channel 2,
so that I can mix between the two channels like a DJ mixer. (FR10)

## Acceptance Criteria

1. **Given** the crossfader is moved (`crossfaderChanged` event, CC 0x3a), **when** the store's action handling that event runs, **then** the crossfader-derived gain stage adjusts channel 1's and channel 2's relative output using a constant-power (equal-power) taper — each channel's gain follows a sin/cos curve of fader position, not a straight line. **And** the on-screen crossfader control updates to reflect the new position.
2. **Given** the crossfader is at center, **when** no other volume/EQ change has occurred, **then** channel 1 and channel 2 each output at their constant-power center-position gain (≈ -3dB attenuation relative to full), so the combined perceived loudness matches either channel alone.

## Scope Note (read first)

Same situation as Stories 2.1/2.2: the backend is already done. Story 1.7's `audioEngine.ts` (`applyMixerParams`) already computes `channel1Gain = cos(crossfader * π/2)` / `channel2Gain = sin(crossfader * π/2)` — the locked constant-power curve (`.memlog.md` #48) — and ramps each channel's crossfader `GainNode` from `mixer.crossfader`, dispatched from real hardware since Story 1.3. **This story's only remaining scope is the on-screen `Crossfader` UI.** AC #2 (center-position ≈ -3dB) is already mathematically guaranteed by the existing `cos(π/4) = sin(π/4) ≈ 0.707 ≈ -3dB` implementation — nothing to newly verify beyond confirming the existing unit coverage of `applyMixerParams`' formula still holds (it does; no changes needed there).

No new store action, no new audio-engine code. UI-only story — the last one in this shape for Epic 2.

## Tasks / Subtasks

- [x] Task 1: `Crossfader` component (AC: #1, #2)
  - [x] Create `src/renderer/src/ui/Crossfader.tsx`: props `{ value: number; onChange: (value: number) => void }` — same controlled-component shape as `Fader`/`EQKnob`.
  - [x] Render as a native horizontal `<input type="range">` labeled "Crossfader", 0 = channel 1, 1 = channel 2, 0.5 = center.
  - [x] Style with Tailwind utilities per the current design direction.
- [x] Task 2: Wire `Crossfader` into `App.tsx` (AC: #1, #2)
  - [x] Reads `useAppStore((state) => state.mixer.crossfader)`, calls `setCrossfader(value)` on change. Placed below the fader/EQ/pad-grid row.
- [x] Task 3: Tests (AC: all)
  - [x] Component test: `Crossfader` renders at the given `value`; changing it calls `onChange`; no call on mount.
  - [x] Single-dispatch-path: same reasoning as prior two stories — already covered by `connection.test.ts` (event → `setCrossfader`) and `appStore.test.ts` (`setCrossfader` → state); added an e2e check.
- [x] Task 4: Final acceptance pass
  - [x] `npm run lint`, `npm run typecheck`, `npm test` clean (agent-run: 203/203 tests). `npm run dev` (drag the on-screen crossfader across its range with pads playing on both channels, confirm the balance audibly shifts and stays at comparable perceived loudness through the center; confirm hardware crossfader still works and moves the on-screen control) (user-run, pending).
  - [x] Update File List, Change Log, Status. **This closes Epic 2.**

## Dev Notes

- AD-3: `Crossfader` must never call anything but `setCrossfader`.
- AD-4 / locked crossfader curve (`.memlog.md` #48): constant-power, already implemented in `audioEngine.ts` — do not reimplement or duplicate the cos/sin math in the UI component, which only ever passes the raw `[0,1]` fader position through `setCrossfader`.
- Reuse the `Fader`/`EQKnob` controlled-component pattern for consistency.

### Project Structure Notes

- New: `src/renderer/src/ui/Crossfader.tsx` (+ test).
- Modified: `src/renderer/src/App.tsx`.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 2.3: Crossfader Balance Control]
- [Source: ARCHITECTURE-SPINE.md#AD-3, AD-4]
- [Source: 2-1-channel-volume-control.md, 2-2-channel-eq-control.md] — established pattern this story repeats for the last time in Epic 2

## Dev Agent Record

### Agent Model Used

Claude Sonnet 5 (claude-sonnet-5)

### Debug Log References

None — all tests passed following each red-then-green step.

### Completion Notes List

- Third and last story in this shape for Epic 2: backend already complete since Story 1.7 (constant-power crossfader gain, locked `.memlog.md` #48), only the on-screen `Crossfader` UI was missing.
- `Crossfader` deliberately contains no curve math — it only ever passes the raw `[0,1]` fader position to `setCrossfader`; the cos/sin taper lives exclusively in `audioEngine.ts`, per AD-3/AD-4, so there is exactly one place that formula could ever drift.
- Epic 2 (Channel Mixing) is now complete: all three mixer controls (volume, EQ, crossfader) have on-screen UI wired to the same store actions hardware already dispatches to, closing out FR8/FR9/FR10.
- All tests pass: 203/203, lint/typecheck clean.

### File List

- `src/renderer/src/ui/Crossfader.tsx` (new)
- `src/renderer/src/ui/Crossfader.test.tsx` (new)
- `src/renderer/src/App.tsx` (modified — wires `Crossfader` to `mixer.crossfader`/`setCrossfader`)
- `e2e/app.spec.ts` (modified — added on-screen crossfader e2e test)

## Change Log

- 2026-07-04: Story 2.3 implemented — on-screen `Crossfader` component added, wired to the existing `setCrossfader` action/AD-4 constant-power crossfader backend (built in Story 1.7). 203/203 tests pass, lint/typecheck clean. Status: review. **Epic 2 (Channel Mixing) complete.**
