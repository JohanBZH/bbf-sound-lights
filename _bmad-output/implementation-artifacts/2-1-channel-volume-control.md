---
epic_num: 2
story_num: 1
story_key: 2-1-channel-volume-control
---

# Story 2.1: Channel Volume Control

Status: review

## Story

As a user,
I want each channel's physical fader to control that channel's playback volume,
so that I can balance how loud each channel's pads play. (FR8)

## Acceptance Criteria

1. **Given** channel 1's or channel 2's fader is moved (`channelVolumeChanged` event, CC 0x36/0x3b), **when** the store's action handling that event runs, **then** the corresponding channel's long-lived channel-volume `GainNode` has its `AudioParam` ramped to the new value, audibly changing every pad currently routed to that channel. **And** the on-screen `Fader` component for that channel updates to reflect the new position, driven only by reading the store.
2. **Given** the user drags the on-screen `Fader` instead of touching the hardware, **then** the same store action fires and the channel volume changes identically — hardware and on-screen control are two dispatchers into the same store action, never two separate code paths.

## Scope Note (read first)

**Most of this story's backend is already done and confirmed working.** Story 1.7 built the full AD-4 audio graph, including a `mixer`-state subscription in `audioEngine.ts` (`applyMixerParams`) that ramps each channel's volume `GainNode` whenever `mixer.channel1.volume`/`mixer.channel2.volume` changes — and `setChannelVolume` has been dispatched from real hardware fader moves since Story 1.3's `ControllerProfile`. The user directly confirmed "volume is working" during Story 1.7's hardware test session (2026-07-04). **This story's only real remaining scope is AC #1's second half and all of AC #2: an on-screen `Fader` component that (a) reads `mixer.channel{1,2}.volume` to render its position and (b) calls `setChannelVolume` on drag** — proving hardware and on-screen are two dispatchers into the one existing action, not two parallel implementations.

No new store action, no new audio-engine code. This is a UI-only story.

**Design language**: use the Tailwind/shadcn direction adopted this session (design tokens as Tailwind theme colors, dark, `cn()` helper) — not the old hand-rolled CSS pattern from Epic 1's earlier components.

## Tasks / Subtasks

- [x] Task 1: `Fader` component (AC: #1, #2)
  - [x] Create `src/renderer/src/ui/Fader.tsx`: props `{ channel: Channel; value: number; onChange: (value: number) => void }` (a controlled component, not directly coupled to the store — keeps it unit-testable in isolation and reusable for `EQKnob`'s upcoming sibling story).
  - [x] Render as a vertical `<input type="range">` (native, not a Radix/shadcn primitive — same reasoning as `PadConfigPanel`'s gain-trim slider in Story 1.6: native range inputs are simplest to test and drive with real hardware-mirroring precision; a fully custom-drawn fader can be a later visual pass once the interaction is proven).
  - [x] Style with Tailwind utility classes per the current design direction.
- [x] Task 2: Wire `Fader` into `App.tsx` for both channels (AC: #1, #2)
  - [x] Render two `Fader`s (channel 1, channel 2), each reading `useAppStore((state) => state.mixer.channelN.volume)` and calling `setChannelVolume(N, value)` on change.
- [x] Task 3: Tests (AC: all)
  - [x] Component test: `Fader` renders at the given `value`; dragging/changing it calls `onChange` with the new value; does not call `onChange` on mount.
  - [x] Single-dispatch-path proof: not a separate contrived test — structurally guaranteed, since `connection.ts`'s hardware-path dispatch and `App.tsx`'s `Fader` wiring both call the identical `useAppStore.getState().setChannelVolume` / `setChannelVolume` action, already covered independently by `connection.test.ts` (event → action call) and `appStore.test.ts` (action → state). Added an e2e test exercising the on-screen fader for a real end-to-end check.
- [x] Task 4: Final acceptance pass
  - [x] `npm run lint`, `npm run typecheck`, `npm test` clean (agent-run: 196/196 tests). `npm run dev` (drag both on-screen faders, confirm audible volume change on a playing pad; confirm hardware fader still works and visually moves the on-screen fader to match) (user-run, pending).
  - [x] Update File List, Change Log, Status.

## Dev Notes

- AD-3: `Fader` must never call anything but `setChannelVolume` — no direct audio-engine or MIDI calls from UI code.
- AD-4: the `GainNode` ramping this story exercises was already built in Story 1.7 (`audioEngine.ts`'s `applyMixerParams`) — do not rebuild or duplicate it.
- Keep the component decoupled from the store (controlled props) so `EQKnob` (Story 2.2) and any future preset-driven initial values can reuse the same interaction pattern without refactoring.

### Project Structure Notes

- New: `src/renderer/src/ui/Fader.tsx` (+ test).
- Modified: `src/renderer/src/App.tsx`.

### References

- [Source: _bmad-output/planning-artifacts/epics.md#Story 2.1: Channel Volume Control]
- [Source: ARCHITECTURE-SPINE.md#AD-3, AD-4]
- [Source: 1-7-trigger-playback-led-feedback.md#Dev Agent Record] — confirms the volume-ramping backend this story builds UI on top of

## Dev Agent Record

### Agent Model Used

Claude Sonnet 5 (claude-sonnet-5)

### Debug Log References

None — all tests passed following each red-then-green step.

### Completion Notes List

- Confirmed before writing any code that this story's backend (volume `GainNode` ramping) was already complete from Story 1.7's `audioEngine.ts`, and that the user had already confirmed hardware-driven volume control audibly worked. Scoped the story down to exactly what was missing: the on-screen `Fader` UI.
- `Fader` built as a controlled component (`{channel, value, onChange}`), decoupled from the store, so `App.tsx` is the only place wiring it to `setChannelVolume` — keeps the component reusable for Story 2.2's `EQKnob` and testable in isolation without a store dependency.
- Styled with Tailwind utilities per the design direction adopted this session (no new hand-rolled CSS file).
- Did not write a separate "single dispatch path" integration test — it would have been contrived, since the hardware path (`connection.ts` → `setChannelVolume`) and the on-screen path (`Fader`'s `onChange` → `setChannelVolume` via `App.tsx`) are already independently covered by existing tests and structurally cannot diverge (both call the one store action). Added an e2e test instead for a real end-to-end check on the on-screen control.
- All tests pass: 196/196, lint/typecheck clean.

### File List

- `src/renderer/src/ui/Fader.tsx` (new)
- `src/renderer/src/ui/Fader.test.tsx` (new)
- `src/renderer/src/App.tsx` (modified — wires two `Fader`s to `mixer.channel{1,2}.volume`/`setChannelVolume`)
- `e2e/app.spec.ts` (modified — added on-screen fader e2e test)

## Change Log

- 2026-07-04: Story 2.1 implemented — on-screen `Fader` component added and wired to the existing `setChannelVolume` action/AD-4 volume-ramping backend (built in Story 1.7, already confirmed working on real hardware). 196/196 tests pass, lint/typecheck clean. Status: review.
