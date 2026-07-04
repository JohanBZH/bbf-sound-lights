---
epic_num: 2
story_num: 2
story_key: 2-2-channel-eq-control
---

# Story 2.2: Channel EQ Control

Status: review

## Story

As a user,
I want each channel's physical low/mid/high EQ knobs to shape that channel's tone,
so that I can shape the sound of everything playing on that channel. (FR9)

## Acceptance Criteria

1. **Given** a channel's high, mid, or low EQ knob is turned (`eqChanged` event, CC 0x37-39 for channel 1 / 0x3c-3e for channel 2), **when** the store's action handling that event runs, **then** the corresponding channel's matching `BiquadFilterNode` (lowshelf/peaking/highshelf) has its gain `AudioParam` ramped to the new value. **And** the on-screen `EQKnob` component for that band updates to reflect the new position.
2. **Given** the user turns the on-screen `EQKnob` instead of the hardware, **then** the same store action fires and the EQ changes identically, per the same single-dispatch-path rule as Story 2.1. **And** no per-sample/per-pad EQ exists — turning a channel's EQ affects every pad currently routed to that channel, never a single pad.

## Scope Note (read first)

Same situation as Story 2.1: the backend is already done. Story 1.7's `audioEngine.ts` (`applyMixerParams`) already ramps each channel's 3 `BiquadFilterNode`s (lowshelf/peaking/highshelf) from `mixer.channel{1,2}.eqLow/eqMid/eqHigh`, and `setEq` has been dispatched from real hardware knob turns since Story 1.3. **This story's only remaining scope is the on-screen `EQKnob` UI** — reusing `Fader`'s controlled-component pattern from Story 2.1, not rebuilding anything in the store or audio engine.

No new store action, no new audio-engine code. UI-only story.

## Tasks / Subtasks

- [x] Task 1: `EQKnob` component (AC: #1, #2)
  - [x] Create `src/renderer/src/ui/EQKnob.tsx`: props `{ channel: Channel; band: EqBand; value: number; onChange: (value: number) => void }` — same controlled-component shape as `Fader` (Story 2.1).
  - [x] Render as a native `<input type="range">` (horizontal, labeled with channel + band) — same rationale as `Fader`: native inputs are simplest to test/drive precisely; a knob-styled visual can come later.
  - [x] Style with Tailwind utilities per the current design direction.
- [x] Task 2: Wire 6 `EQKnob`s into `App.tsx` (2 channels × 3 bands) (AC: #1, #2)
  - [x] Each reads `useAppStore((state) => state.mixer.channelN.eqBand)` and calls `setEq(N, band, value)` on change.
- [x] Task 3: Tests (AC: all)
  - [x] Component test: `EQKnob` renders at the given `value` with the right accessible label (channel + band); changing it calls `onChange`; no call on mount.
  - [x] Single-dispatch-path: same reasoning as Story 2.1 — already covered independently by `connection.test.ts` (event → `setEq`) and `appStore.test.ts` (`setEq` → state); added an e2e check for the real on-screen path.
- [x] Task 4: Final acceptance pass
  - [x] `npm run lint`, `npm run typecheck`, `npm test` clean (agent-run: 200/200 tests). `npm run dev` (turn each on-screen EQ knob, confirm audible tonal change on a playing pad; confirm hardware knobs still work and move the matching on-screen knob) (user-run, pending).
  - [x] Update File List, Change Log, Status.

## Dev Notes

- AD-3: `EQKnob` must never call anything but `setEq`.
- AD-4: the `BiquadFilterNode` gain ramping this story exercises was already built in Story 1.7 — do not rebuild.
- Reuse `Fader`'s controlled-component pattern (props in, `onChange` out, no store coupling) for consistency.

### Project Structure Notes

- New: `src/renderer/src/ui/EQKnob.tsx` (+ test).
- Modified: `src/renderer/src/App.tsx`.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 2.2: Channel EQ Control]
- [Source: ARCHITECTURE-SPINE.md#AD-3, AD-4]
- [Source: 2-1-channel-volume-control.md] — established the controlled-component + backend-already-exists pattern this story repeats

## Dev Agent Record

### Agent Model Used

Claude Sonnet 5 (claude-sonnet-5)

### Debug Log References

None — all tests passed following each red-then-green step.

### Completion Notes List

- Same pattern as Story 2.1: confirmed the `BiquadFilterNode` gain ramping already existed in `audioEngine.ts` before writing any code, and scoped this story down to the on-screen `EQKnob` UI only.
- `EQKnob` mirrors `Fader`'s controlled-component shape exactly (`{channel, band, value, onChange}` in, no store coupling) for consistency between the two mixer controls.
- `App.tsx` switched from separate `channel1Volume`/`channel2Volume` selectors (Story 2.1) to a single `mixer` selector, since this story also needs both channels' EQ values — small refactor, no behavior change, still store-derived-only per AD-3.
- All tests pass: 200/200, lint/typecheck clean.

### File List

- `src/renderer/src/ui/EQKnob.tsx` (new)
- `src/renderer/src/ui/EQKnob.test.tsx` (new)
- `src/renderer/src/App.tsx` (modified — wires 6 `EQKnob`s, one `mixer` selector instead of two per-channel volume selectors)
- `e2e/app.spec.ts` (modified — added on-screen EQ knob e2e test)

## Change Log

- 2026-07-04: Story 2.2 implemented — on-screen `EQKnob` component added (6 instances: 2 channels × 3 bands), wired to the existing `setEq` action/AD-4 EQ-ramping backend (built in Story 1.7). 200/200 tests pass, lint/typecheck clean. Status: review.
