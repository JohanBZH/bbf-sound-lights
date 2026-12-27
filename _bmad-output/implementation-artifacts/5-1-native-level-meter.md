---
epic_num: 5
story_num: 1
story_key: 5-1-native-level-meter
---

# Story 5.1: Native Level Meter, Device Selection and Live Readout

Status: review

## Story

As the host,
I want the app to measure the room level continuously from the mic I choose,
so that I can set the mic gain before a vote and trust what is measured. (FR18, FR19, FR20, FR26, FR27-status, NFR7, NFR8)

## Acceptance Criteria

See [epics.md#Story 5.1](../planning-artifacts/epics.md). Summary: always-live meter on the
chosen device (USB by identity, fallback to Internal with a pop-up), 0.5 s readout in the top
row, DSP verified by `cargo test` (full-scale sine = -3.01 dBFS, unaligned 2 s burst caught at
20 ms resolution), app fully usable when the addon is missing.

## Scope Note (read first)

- **Spike results (2026-10-19, this machine).** cpal 0.18's default Linux host is ALSA, which
  lists ~30 entries (`hw:`, `plughw:`, `dsnoop:`, `sysdefault:`, plugins) and whose `hw:`
  devices conflict with PipeWire. With the `pulseaudio` feature (pure-Rust client, no system
  library), the PulseAudio host lists exactly the PipeWire sources:
  `alsa_input.usb-Nor-Tec_streaming_mic_…analog-stereo` ("Nor-Tec streaming mic Stéréo
  analogique") and `alsa_input.pci-0000_00_1b.0.analog-stereo` ("Audio interne Stéréo
  analogique"), plus `.monitor` sources to exclude. Requesting `f32` works even though the
  Nor-Tec's native format is `s16`: the server converts. 48 kHz stereo.
- **Measured levels (3 s, quiet room):** Nor-Tec -46.6 dBFS RMS / -36 dBFS peak. Internal mic
  -3.9 dBFS RMS / 0 dBFS peak, i.e. saturated: its OS input gain is far too high, it is unusable
  as a fallback until turned down in the sound settings. Default scale is therefore
  **bottom -50 dBFS, top -10 dBFS** (hypothesis: a loud crowd's 2 s average sits well below its
  peaks; retune after the first real event).
- The WIP `start_audio_stream` (WLED UDP in the audio callback, default device, one IPC call per
  buffer) is replaced entirely. WLED output returns in the ESP32 session, fed from reports, not
  from the audio callback.

## Tasks / Subtasks

- [x] Task 1: Rust meter (`audio-input/src/meter.rs`), pure DSP, no cpal: block energy, 2 s ring,
  window level, take max per block, clip detection; `cargo test` for the ACs.
- [x] Task 2: Rust capture (`audio-input/src/lib.rs`): `listInputDevices`, `startMeter(deviceId,
  onReport)`, `stopMeter`, `startTake`, `stopTake`. Capture thread owns the stream and reports
  every 0.5 s; control via channel; callback publishes via atomics.
- [x] Task 3: Make the addon a real dependency (`file:audio-input`), `build:audio` script,
  asarUnpack `*.node`, exclude Rust sources/target from packaging, ESLint ignore.
- [x] Task 4: Main process `soundcheck/` (device resolution + fallback, settings JSON, meter
  service forwarding reports), `media` permission, IPC + preload + shared types.
- [x] Task 5: Store slice + top-row readout + gear settings popover + fallback pop-up;
  `ConnectionStatus` icon-only with tooltip.
- [x] Task 6: Tests and gate.

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Completion Notes List

- `audio-input/src/meter.rs`: pure DSP, 11 `cargo test` cases (full-scale sine -3.01 dBFS, -6 dB per halving,
  no window before 2 s, blocks spanning callbacks, unaligned burst caught at 20 ms resolution, take ignores
  pre-start audio, too-short take, clipping, take restart).
- `audio-input/src/lib.rs`: audio callback owns the `Meter` and publishes through atomics tagged with a take
  generation; a capture thread owns the stream and reports every 0.5 s; `stopTake` waits (max 250 ms) for the
  audio thread to acknowledge, so the result is exact.
- **Found while testing:** opening a stream through the PulseAudio host takes ~2 s. The first version of
  `startMeter` waited for it and would have frozen Electron's main process; it now returns immediately and
  reports startup failures through the callback. `stopMeter` does not join the thread for the same reason.
- Device loss is detected two ways: cpal's error callback, and a watchdog (no audio for 1.5 s), since a
  backend may never report an unplug.
- `MeterService` (main) re-resolves the device after any error (USB gone -> Internal + fallback flag) and
  retries every 2 s while no device exists. 9 unit tests with a fake native module.
- The addon is an npm `file:` dependency, symlinked (`.npmrc install-links=false`) so a Rust rebuild is picked
  up without reinstalling. Loaded with a dynamic `import()` inside try/catch (NFR8).
- Packaging: `.node` unpacked from asar, Rust tree excluded. Verified by launching `dist/linux-unpacked` with
  Playwright: meter `running` on the Nor-Tec at -47.1 dBFS.
- e2e: meter running + a too-short take round trip (does not write a vote into the real userData, which the
  e2e run shares with the app). 13 older e2e tests fail identically on the untouched baseline commit
  (pad grid, sample library, faders, presets): pre-existing, not caused by this epic.

### File List

audio-input/{Cargo.toml,package.json,index.js,index.d.ts,src/lib.rs,src/meter.rs}, .npmrc, package.json,
electron-builder.yml, eslint.config.mjs, src/main/{index.ts,meterService.ts(+test),soundcheckSettings.ts(+test)},
src/main/audioInput.ts (deleted, WIP superseded), src/preload/index.ts, src/shared/types/{soundcheck.ts,ipc.ts(+test)},
src/renderer/src/ui/{LiveLevel.tsx,SoundcheckSettingsButton.tsx,FallbackWarning.tsx,ConnectionStatus.tsx(+test)},
src/renderer/src/App.tsx, e2e/app.spec.ts
