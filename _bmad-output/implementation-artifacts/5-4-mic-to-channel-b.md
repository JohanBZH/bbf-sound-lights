---
epic_num: 5
story_num: 4
story_key: 5-4-mic-to-channel-b
---

# Story 5.4: Mic to Channel B

Status: review

## Story

As the host,
I want to talk into the mic through channel B,
so that I can announce propositions through the same mixer. (FR25)

## Acceptance Criteria

See [epics.md#Story 5.4](../planning-artifacts/epics.md).

## Scope Note (read first)

- Two independent paths on one device: Rust measures (raw), the renderer listens
  (`getUserMedia`, noise suppression on, AGC and echo cancellation off). PipeWire shares the
  source between both clients.
- Device matching: the renderer picks the `audioinput` whose label equals the PulseAudio
  description reported by main (Chromium uses the same descriptions); falls back to the default
  input.
- Effective gain = `micEnabled && !takeRecording`, so "restore after the take" needs no saved
  state: the user's intent (`micEnabled`) is never overwritten.
- Chain: `MediaStreamAudioSourceNode → micGain (ramped 0/1) → channel 2 volume` (AD-4 chain from
  the channel volume onward, so EQ, crossfader and the master limiter apply).

## Tasks / Subtasks

- [x] Task 1: `audio/micInput.ts` (lazy stream open, gain ramp, device change re-open) + tests.
- [x] Task 2: Store `micEnabled`/`toggleMic`; button in Playlist B transport row (locked during a
  take, dimmed when channel B is silent through fader/crossfader) + tests.
- [ ] Task 3: Latency check on real hardware (user-run, pending).

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Completion Notes List

- Verified in e2e on this machine: Chromium's audioinput label equals the meter's PulseAudio description
  ("Nor-Tec streaming mic Stéréo analogique"), so name matching selects the same physical mic.
- Labels are hidden before the first capture permission is used; `openStream` looks the device up again
  after opening a default stream.
- Not done: latency measurement (Task 3) needs a listening test on the PA.

### File List

src/renderer/src/audio/micInput.ts(+test), src/renderer/src/ui/{MicToggleButton.tsx,PlaylistPanel.tsx},
src/main/index.ts (media permission)
