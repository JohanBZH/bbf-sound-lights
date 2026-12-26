//! Pure level-measurement DSP. No cpal, no napi: everything here is plain arithmetic on
//! sample slices, so it is unit-testable with synthetic signals (`cargo test`).
//!
//! Vocabulary (AD-12):
//! - a **block** is 20 ms of audio (all channels pooled); its value is the mean of the
//!   squared samples, i.e. its energy per sample;
//! - the **window** is the last 2 s, i.e. the last `WINDOW_BLOCKS` blocks; its level is the
//!   mean of the block energies, converted to dBFS;
//! - the **fast level** is the same mean over the last 300 ms only (`FAST_BLOCKS`). The 2 s
//!   window is steady enough to compare two crowds, and for that very reason too slow to
//!   steer by: a crowd that changes its volume sees the 2 s level finish moving two seconds
//!   later. 300 ms is close to the "Fast" response of a sound level meter;
//! - a **take** tracks the maximum window level reached, re-evaluated after every block (20 ms
//!   resolution), counting only windows made entirely of blocks recorded during the take.

/// 50 blocks per second = 20 ms blocks.
pub const BLOCKS_PER_SECOND: u32 = 50;
/// 2 s window of 20 ms blocks.
pub const WINDOW_BLOCKS: usize = 100;
/// 300 ms of 20 ms blocks, for the fast level. Must not exceed WINDOW_BLOCKS: both levels are
/// read from the same ring.
pub const FAST_BLOCKS: usize = 15;
/// A sample at or above this magnitude counts as clipping (about -0.01 dBFS).
pub const CLIP_THRESHOLD: f32 = 0.999;
/// Digital silence has no finite dB value; anything quieter reads as this floor.
pub const FLOOR_DBFS: f64 = -120.0;

pub fn energy_to_dbfs(mean_square: f64) -> f64 {
  if mean_square <= 0.0 {
    return FLOOR_DBFS;
  }
  (10.0 * mean_square.log10()).max(FLOOR_DBFS)
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TakeSnapshot {
  /// None until the take has one complete 2 s window.
  pub max_dbfs: Option<f64>,
  /// Blocks completed since the take started (x 20 ms = elapsed time).
  pub blocks: u64,
  pub clipped: bool,
}

struct Take {
  blocks: u64,
  max_energy: Option<f64>,
  clipped: bool,
}

pub struct Meter {
  /// Interleaved samples per block: frames per block x channels.
  samples_per_block: usize,
  block_sum: f64,
  block_len: usize,
  /// Ring of the last WINDOW_BLOCKS block energies. Fixed-size array: allocated once, so the
  /// audio callback never allocates.
  ring: [f64; WINDOW_BLOCKS],
  ring_pos: usize,
  ring_filled: usize,
  blocks_total: u64,
  take: Option<Take>,
  clipped_since_read: bool,
}

impl Meter {
  pub fn new(sample_rate: u32, channels: u16) -> Self {
    let frames_per_block = (sample_rate / BLOCKS_PER_SECOND).max(1) as usize;
    Meter {
      samples_per_block: frames_per_block * channels.max(1) as usize,
      block_sum: 0.0,
      block_len: 0,
      ring: [0.0; WINDOW_BLOCKS],
      ring_pos: 0,
      ring_filled: 0,
      blocks_total: 0,
      take: None,
      clipped_since_read: false,
    }
  }

  /// Feeds interleaved samples. Callback-sized chunks do not need to line up with blocks:
  /// a block can span two callbacks.
  pub fn process(&mut self, samples: &[f32]) {
    for &sample in samples {
      if sample.abs() >= CLIP_THRESHOLD {
        self.clipped_since_read = true;
        if let Some(take) = self.take.as_mut() {
          take.clipped = true;
        }
      }
      let x = sample as f64;
      self.block_sum += x * x;
      self.block_len += 1;
      if self.block_len == self.samples_per_block {
        self.finish_block();
      }
    }
  }

  fn finish_block(&mut self) {
    let energy = self.block_sum / self.block_len as f64;
    self.block_sum = 0.0;
    self.block_len = 0;

    self.ring[self.ring_pos] = energy;
    self.ring_pos = (self.ring_pos + 1) % WINDOW_BLOCKS;
    self.ring_filled = (self.ring_filled + 1).min(WINDOW_BLOCKS);
    self.blocks_total += 1;

    // Summing 100 values every 20 ms is negligible, and recomputing (instead of keeping a
    // running sum with add/subtract) means floating-point error can never accumulate.
    let window_energy = self.window_energy();
    if let Some(take) = self.take.as_mut() {
      take.blocks += 1;
      if take.blocks >= WINDOW_BLOCKS as u64 {
        if let Some(energy) = window_energy {
          take.max_energy = Some(take.max_energy.map_or(energy, |max| max.max(energy)));
        }
      }
    }
  }

  fn window_energy(&self) -> Option<f64> {
    if self.ring_filled < WINDOW_BLOCKS {
      return None;
    }
    Some(self.ring.iter().sum::<f64>() / WINDOW_BLOCKS as f64)
  }

  /// Current 2 s level, None during the first 2 s after start.
  pub fn window_dbfs(&self) -> Option<f64> {
    self.window_energy().map(energy_to_dbfs)
  }

  /// Level of the last 300 ms, None during the first 300 ms after start. Read from the same
  /// ring as the 2 s window: its newest FAST_BLOCKS entries, walking back from the write
  /// position.
  pub fn fast_dbfs(&self) -> Option<f64> {
    if self.ring_filled < FAST_BLOCKS {
      return None;
    }
    let mut sum = 0.0;
    for back in 1..=FAST_BLOCKS {
      sum += self.ring[(self.ring_pos + WINDOW_BLOCKS - back) % WINDOW_BLOCKS];
    }
    Some(energy_to_dbfs(sum / FAST_BLOCKS as f64))
  }

  pub fn blocks_total(&self) -> u64 {
    self.blocks_total
  }

  /// Starts (or restarts) a take. The partial block in progress is dropped, so every block
  /// a take's windows are made of was recorded entirely after the start. The ring itself is
  /// kept: the live readout does not jump.
  pub fn start_take(&mut self) {
    self.block_sum = 0.0;
    self.block_len = 0;
    self.take = Some(Take {
      blocks: 0,
      max_energy: None,
      clipped: false,
    });
  }

  pub fn take_running(&self) -> bool {
    self.take.is_some()
  }

  pub fn take_snapshot(&self) -> Option<TakeSnapshot> {
    self.take.as_ref().map(|take| TakeSnapshot {
      max_dbfs: take.max_energy.map(energy_to_dbfs),
      blocks: take.blocks,
      clipped: take.clipped,
    })
  }

  /// Ends the take and returns its final values.
  pub fn stop_take(&mut self) -> Option<TakeSnapshot> {
    let snapshot = self.take_snapshot();
    self.take = None;
    snapshot
  }

  /// Whether any sample clipped since the last call (for the live readout's indicator).
  pub fn take_recent_clip(&mut self) -> bool {
    std::mem::replace(&mut self.clipped_since_read, false)
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::f64::consts::PI;

  const RATE: u32 = 48_000;

  fn sine(amplitude: f64, seconds: f64, channels: u16) -> Vec<f32> {
    let frames = (RATE as f64 * seconds) as usize;
    let mut out = Vec::with_capacity(frames * channels as usize);
    for i in 0..frames {
      let value = (amplitude * (2.0 * PI * 1000.0 * i as f64 / RATE as f64).sin()) as f32;
      for _ in 0..channels {
        out.push(value);
      }
    }
    out
  }

  fn silence(seconds: f64, channels: u16) -> Vec<f32> {
    vec![0.0; (RATE as f64 * seconds) as usize * channels as usize]
  }

  #[test]
  fn full_scale_sine_reads_minus_3_01_dbfs() {
    let mut meter = Meter::new(RATE, 2);
    meter.process(&sine(1.0, 2.5, 2));
    let level = meter.window_dbfs().unwrap();
    assert!((level - (-3.0103)).abs() < 0.05, "got {level}");
  }

  #[test]
  fn half_amplitude_is_6_db_lower() {
    let mut meter = Meter::new(RATE, 1);
    meter.process(&sine(0.5, 2.5, 1));
    let level = meter.window_dbfs().unwrap();
    assert!((level - (-9.031)).abs() < 0.05, "got {level}");
  }

  #[test]
  fn no_window_before_two_seconds() {
    let mut meter = Meter::new(RATE, 2);
    meter.process(&sine(1.0, 1.9, 2));
    assert_eq!(meter.window_dbfs(), None);
  }

  #[test]
  fn fast_level_is_ready_after_300_ms_and_reads_the_same_scale() {
    let mut meter = Meter::new(RATE, 2);
    meter.process(&sine(1.0, 0.28, 2));
    assert_eq!(meter.fast_dbfs(), None);
    meter.process(&sine(1.0, 0.02, 2));
    let level = meter.fast_dbfs().unwrap();
    assert!((level - (-3.0103)).abs() < 0.05, "got {level}");
  }

  #[test]
  fn fast_level_follows_a_change_the_window_has_not_caught_up_with() {
    // Loud for 3 s, then 12 dB quieter for 0.3 s: the fast level is already at the new
    // volume, the 2 s window still reads mostly the old one.
    let mut meter = Meter::new(RATE, 1);
    meter.process(&sine(1.0, 3.0, 1));
    meter.process(&sine(0.25, 0.3, 1));
    let fast = meter.fast_dbfs().unwrap();
    assert!((fast - (-15.05)).abs() < 0.05, "got {fast}");
    let window = meter.window_dbfs().unwrap();
    assert!(window > -4.0, "got {window}");
  }

  #[test]
  fn fast_level_reads_across_the_wrap_of_the_ring() {
    // 2.1 s in, the write position has wrapped: the newest 300 ms sit partly at the end of
    // the ring and partly at its start.
    let mut meter = Meter::new(RATE, 1);
    meter.process(&sine(1.0, 1.9, 1));
    meter.process(&sine(0.5, 0.2, 1));
    meter.process(&sine(0.25, 0.1, 1));
    // Last 300 ms: 0.2 s at half amplitude, 0.1 s at a quarter.
    let expected = 10.0 * ((2.0 * 0.125 + 0.03125) / 3.0_f64).log10();
    let fast = meter.fast_dbfs().unwrap();
    assert!(
      (fast - expected).abs() < 0.05,
      "got {fast}, expected {expected}"
    );
  }

  #[test]
  fn silence_reads_the_floor() {
    let mut meter = Meter::new(RATE, 2);
    meter.process(&silence(2.0, 2));
    assert_eq!(meter.window_dbfs(), Some(FLOOR_DBFS));
  }

  #[test]
  fn blocks_can_span_callbacks() {
    let signal = sine(0.5, 2.5, 2);
    let mut whole = Meter::new(RATE, 2);
    whole.process(&signal);
    let mut chunked = Meter::new(RATE, 2);
    for chunk in signal.chunks(333) {
      chunked.process(chunk);
    }
    assert_eq!(whole.window_dbfs(), chunked.window_dbfs());
  }

  #[test]
  fn take_shorter_than_window_has_no_result() {
    let mut meter = Meter::new(RATE, 2);
    meter.process(&silence(3.0, 2));
    meter.start_take();
    meter.process(&sine(1.0, 1.9, 2));
    let result = meter.stop_take().unwrap();
    assert_eq!(result.max_dbfs, None);
    assert_eq!(result.blocks, 95);
  }

  #[test]
  fn take_ignores_audio_from_before_its_start() {
    let mut meter = Meter::new(RATE, 2);
    // Loud before the take, quiet during it: the take max must be the quiet level.
    meter.process(&sine(1.0, 3.0, 2));
    meter.start_take();
    meter.process(&sine(0.1, 2.5, 2));
    let max = meter.stop_take().unwrap().max_dbfs.unwrap();
    assert!((max - (-23.01)).abs() < 0.05, "got {max}");
  }

  #[test]
  fn unaligned_burst_is_caught_at_block_resolution() {
    // A 2 s burst starting 0.5 s into the take: a meter evaluated only every second would
    // see at most 1.5 s of it (about -1.25 dB low). Evaluated every 20 ms, the take max is
    // the burst's true level.
    let mut meter = Meter::new(RATE, 2);
    meter.start_take();
    meter.process(&silence(0.5, 2));
    meter.process(&sine(1.0, 2.0, 2));
    meter.process(&silence(1.5, 2));
    let max = meter.stop_take().unwrap().max_dbfs.unwrap();
    assert!((max - (-3.0103)).abs() < 0.05, "got {max}");
  }

  #[test]
  fn take_max_keeps_the_loudest_window() {
    let mut meter = Meter::new(RATE, 2);
    meter.start_take();
    meter.process(&sine(0.5, 3.0, 2));
    meter.process(&sine(1.0, 2.0, 2));
    meter.process(&sine(0.25, 3.0, 2));
    let max = meter.stop_take().unwrap().max_dbfs.unwrap();
    assert!((max - (-3.0103)).abs() < 0.05, "got {max}");
  }

  #[test]
  fn clipping_is_flagged_on_the_take_and_the_live_indicator() {
    let mut meter = Meter::new(RATE, 1);
    meter.start_take();
    meter.process(&[0.2, 1.0, 0.3]);
    assert!(meter.take_recent_clip());
    assert!(
      !meter.take_recent_clip(),
      "the live indicator resets once read"
    );
    assert!(meter.stop_take().unwrap().clipped);
  }

  #[test]
  fn restarting_a_take_resets_its_max() {
    let mut meter = Meter::new(RATE, 1);
    meter.start_take();
    meter.process(&sine(1.0, 2.5, 1));
    meter.start_take();
    meter.process(&sine(0.1, 2.5, 1));
    let max = meter.stop_take().unwrap().max_dbfs.unwrap();
    assert!((max - (-23.01)).abs() < 0.05, "got {max}");
  }
}
