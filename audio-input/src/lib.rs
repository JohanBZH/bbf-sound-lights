//! Native audio-input adapter (AD-1 amendment, AD-12): captures one input device with cpal and
//! turns raw samples into levels. Only results cross into JavaScript: a full report twice per
//! second, and the fast level alone ten times per second.
//!
//! Threads involved:
//! - the **JS thread** calls `startMeter`/`stopMeter`/`startTake`/`stopTake`;
//! - the **capture thread** (spawned by `startMeter`) owns the cpal stream, then loops: every
//!   0.1 s it reads the shared atomics and sends the fast level to JS, and every fifth time
//!   (0.5 s) one full report;
//! - the **audio thread** (owned by cpal) runs the data callback. It owns the `Meter`, only does
//!   arithmetic, never locks and never allocates, and publishes through atomics.

mod meter;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use meter::{Meter, BLOCKS_PER_SECOND};
use napi::threadsafe_function::{ThreadsafeFunction, ThreadsafeFunctionCallMode};
use napi_derive::napi;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

/// How often the fast level is sent. A gauge someone steers by needs about ten updates per
/// second to look continuous; more would only add work on the JS side.
const FAST_INTERVAL: Duration = Duration::from_millis(100);
/// One full report every this many fast levels: 5 x 0.1 s = 0.5 s, as before the fast level
/// existed.
const FAST_LEVELS_PER_REPORT: u32 = 5;
/// No audio callback for this long means the device is gone (unplugged, server restarted...),
/// even if the backend never reported an error.
const SILENT_DEVICE_TIMEOUT: Duration = Duration::from_millis(1500);
/// How long `stopTake` waits for the audio thread to acknowledge the stop.
const STOP_ACK_TIMEOUT: Duration = Duration::from_millis(250);

#[napi(object)]
pub struct InputDevice {
  /// Stable identity: the PipeWire/PulseAudio source name on Linux.
  pub id: String,
  /// Human-readable description, also the label Chromium shows for the same source.
  pub name: String,
  /// "usb" or "internal".
  pub kind: String,
}

#[napi(object)]
pub struct LevelReport {
  /// Current 2 s energy average; absent during the first 2 s.
  pub window_dbfs: Option<f64>,
  pub take_active: bool,
  /// Max 2 s level reached in the running take; absent until 2 s into it.
  pub take_max_dbfs: Option<f64>,
  pub take_elapsed_ms: f64,
  pub take_clipped: bool,
  /// Any sample at full scale since the previous report.
  pub clipped_recently: bool,
  /// Set when the device stopped delivering audio; the meter is dead after this report.
  pub device_error: Option<String>,
}

#[napi(object)]
pub struct FastLevel {
  /// Energy average of the last 300 ms; absent during the first 300 ms.
  pub dbfs: Option<f64>,
}

#[napi(object)]
pub struct TakeResult {
  /// Absent when the take was shorter than one complete 2 s window.
  pub max_dbfs: Option<f64>,
  pub duration_ms: f64,
  pub clipped: bool,
}

/// f64 values travel through AtomicU64 as raw bits; NaN encodes "no value".
fn store_f64(slot: &AtomicU64, value: Option<f64>) {
  slot.store(value.unwrap_or(f64::NAN).to_bits(), Ordering::Relaxed);
}

fn load_f64(slot: &AtomicU64) -> Option<f64> {
  let value = f64::from_bits(slot.load(Ordering::Relaxed));
  if value.is_nan() {
    None
  } else {
    Some(value)
  }
}

/// Everything the audio thread shares with the other threads. Requests flow in (take_req_*),
/// results flow out (window, take_*). Each published take value is tagged with the take
/// generation it belongs to, so a reader can never mistake the previous take's numbers for the
/// current one's.
struct Shared {
  take_req_gen: AtomicU64,
  take_req_active: AtomicBool,

  window_dbfs: AtomicU64,
  fast_dbfs: AtomicU64,
  blocks_total: AtomicU64,
  recent_clip: AtomicBool,
  take_gen: AtomicU64,
  take_running: AtomicBool,
  take_max_dbfs: AtomicU64,
  take_blocks: AtomicU64,
  take_clipped: AtomicBool,

  stream_error: Mutex<Option<String>>,
}

impl Shared {
  fn new() -> Self {
    Shared {
      take_req_gen: AtomicU64::new(0),
      take_req_active: AtomicBool::new(false),
      window_dbfs: AtomicU64::new(f64::NAN.to_bits()),
      fast_dbfs: AtomicU64::new(f64::NAN.to_bits()),
      blocks_total: AtomicU64::new(0),
      recent_clip: AtomicBool::new(false),
      take_gen: AtomicU64::new(0),
      take_running: AtomicBool::new(false),
      take_max_dbfs: AtomicU64::new(f64::NAN.to_bits()),
      take_blocks: AtomicU64::new(0),
      take_clipped: AtomicBool::new(false),
      stream_error: Mutex::new(None),
    }
  }
}

/// Runs on the audio thread for every buffer cpal delivers.
fn on_audio(meter: &mut Meter, seen_gen: &mut u64, shared: &Shared, data: &[f32]) {
  let requested_gen = shared.take_req_gen.load(Ordering::Acquire);
  let requested_active = shared.take_req_active.load(Ordering::Acquire);
  if requested_active && requested_gen != *seen_gen {
    meter.start_take();
    *seen_gen = requested_gen;
  } else if !requested_active && meter.take_running() {
    meter.stop_take();
  }

  meter.process(data);

  store_f64(&shared.window_dbfs, meter.window_dbfs());
  store_f64(&shared.fast_dbfs, meter.fast_dbfs());
  shared
    .blocks_total
    .store(meter.blocks_total(), Ordering::Relaxed);
  if meter.take_recent_clip() {
    shared.recent_clip.store(true, Ordering::Relaxed);
  }
  if let Some(take) = meter.take_snapshot() {
    store_f64(&shared.take_max_dbfs, take.max_dbfs);
    shared.take_blocks.store(take.blocks, Ordering::Relaxed);
    shared.take_clipped.store(take.clipped, Ordering::Relaxed);
  }
  shared
    .take_running
    .store(meter.take_running(), Ordering::Relaxed);
  // Release: everything stored above is visible to a thread that Acquire-loads this generation.
  shared.take_gen.store(*seen_gen, Ordering::Release);
}

enum Control {
  Stop,
}

struct Running {
  shared: Arc<Shared>,
  control: mpsc::Sender<Control>,
}

static RUNNING: Mutex<Option<Running>> = Mutex::new(None);

#[cfg(target_os = "linux")]
fn host() -> Result<cpal::Host, String> {
  // PulseAudio host (pure Rust client, served by PipeWire): lists real sources by stable name
  // and shares them with other clients, unlike raw ALSA hw: devices.
  cpal::host_from_id(cpal::HostId::PulseAudio).map_err(|e| format!("PulseAudio host: {e}"))
}

#[cfg(not(target_os = "linux"))]
fn host() -> Result<cpal::Host, String> {
  Ok(cpal::default_host())
}

#[cfg(target_os = "linux")]
fn classify(id: &str, _description: &cpal::DeviceDescription) -> Option<&'static str> {
  if id.ends_with(".monitor") {
    return None; // loopback of an output, not a microphone
  }
  Some(if id.starts_with("alsa_input.usb-") {
    "usb"
  } else {
    "internal"
  })
}

#[cfg(not(target_os = "linux"))]
fn classify(_id: &str, description: &cpal::DeviceDescription) -> Option<&'static str> {
  Some(
    if description.interface_type() == cpal::InterfaceType::Usb {
      "usb"
    } else {
      "internal"
    },
  )
}

fn input_devices() -> Result<Vec<(cpal::Device, InputDevice)>, String> {
  let host = host()?;
  let devices = host.input_devices().map_err(|e| e.to_string())?;
  let mut out = Vec::new();
  for device in devices {
    let (Ok(id), Ok(description)) = (device.id(), device.description()) else {
      continue;
    };
    let id = id.id().to_string();
    if let Some(kind) = classify(&id, &description) {
      let info = InputDevice {
        id,
        name: description.name().to_string(),
        kind: kind.to_string(),
      };
      out.push((device, info));
    }
  }
  Ok(out)
}

#[napi]
pub fn list_input_devices() -> napi::Result<Vec<InputDevice>> {
  input_devices()
    .map(|devices| devices.into_iter().map(|(_, info)| info).collect())
    .map_err(napi::Error::from_reason)
}

fn build_stream(device: &cpal::Device, shared: Arc<Shared>) -> Result<cpal::Stream, String> {
  let supported = device.default_input_config().map_err(|e| e.to_string())?;
  let config: cpal::StreamConfig = supported.config();
  let mut meter = Meter::new(config.sample_rate, config.channels);
  let mut seen_gen = 0u64;

  let data_shared = shared.clone();
  let error_shared = shared;
  // Always ask for f32: the sound server converts from the device's native format (s16 for
  // the Nor-Tec), so the DSP has one sample type to handle.
  let stream = device
    .build_input_stream::<f32, _, _>(
      config,
      move |data: &[f32], _: &cpal::InputCallbackInfo| {
        on_audio(&mut meter, &mut seen_gen, &data_shared, data)
      },
      move |err| {
        // Error callbacks are rare and not real-time critical: locking here is fine.
        if let Ok(mut slot) = error_shared.stream_error.lock() {
          slot.get_or_insert_with(|| err.to_string());
        }
      },
      None,
    )
    .map_err(|e| e.to_string())?;
  stream.play().map_err(|e| e.to_string())?;
  Ok(stream)
}

fn report(shared: &Shared, device_error: Option<String>) -> LevelReport {
  let take_gen = shared.take_gen.load(Ordering::Acquire);
  let take_active = shared.take_req_active.load(Ordering::Acquire)
    && take_gen == shared.take_req_gen.load(Ordering::Acquire);
  let blocks = shared.take_blocks.load(Ordering::Relaxed);
  LevelReport {
    window_dbfs: load_f64(&shared.window_dbfs),
    take_active,
    take_max_dbfs: if take_active {
      load_f64(&shared.take_max_dbfs)
    } else {
      None
    },
    take_elapsed_ms: if take_active {
      blocks as f64 * 1000.0 / BLOCKS_PER_SECOND as f64
    } else {
      0.0
    },
    take_clipped: take_active && shared.take_clipped.load(Ordering::Relaxed),
    clipped_recently: shared.recent_clip.swap(false, Ordering::Relaxed),
    device_error,
  }
}

fn stop_running() {
  let running = RUNNING.lock().ok().and_then(|mut slot| slot.take());
  if let Some(running) = running {
    // Not joined: building a stream can take ~2 s (measured with the PulseAudio host), and
    // joining would freeze Electron's main process for that long. The old thread notices the
    // Stop before its next report and exits on its own.
    let _ = running.control.send(Control::Stop);
  }
}

fn stop_requested(control: &mpsc::Receiver<Control>) -> bool {
  matches!(
    control.try_recv(),
    Ok(Control::Stop) | Err(mpsc::TryRecvError::Disconnected)
  )
}

/// Starts measuring `device_id` (an id from `listInputDevices`). Replaces any running meter.
/// Returns immediately: opening the device happens on the capture thread. `on_report` receives
/// one `LevelReport` every 0.5 s until `stopMeter`, or one final report carrying
/// `deviceError` if the device cannot be opened or stops delivering audio. `on_fast_level`
/// receives the level of the last 300 ms every 0.1 s, for as long as reports are sent.
#[napi]
pub fn start_meter(
  device_id: String,
  on_report: ThreadsafeFunction<LevelReport>,
  on_fast_level: ThreadsafeFunction<FastLevel>,
) {
  stop_running();

  let shared = Arc::new(Shared::new());
  let (control_tx, control_rx) = mpsc::channel::<Control>();
  let thread_shared = shared.clone();

  // The stream is created inside the capture thread and never leaves it: cpal streams are not
  // Send on every platform, so the thread that builds it is the one that keeps it alive.
  thread::spawn(move || {
    let stream = input_devices().and_then(|devices| {
      let (device, _) = devices
        .into_iter()
        .find(|(_, info)| info.id == device_id)
        .ok_or_else(|| format!("input device not found: {device_id}"))?;
      build_stream(&device, thread_shared.clone())
    });
    let _stream = match stream {
      Ok(stream) => stream,
      Err(error) => {
        if !stop_requested(&control_rx) {
          on_report.call(
            Ok(report(&thread_shared, Some(error))),
            ThreadsafeFunctionCallMode::NonBlocking,
          );
        }
        return;
      }
    };

    let mut last_blocks = 0u64;
    let mut last_progress = Instant::now();
    let mut fast_levels_sent = 0u32;
    loop {
      match control_rx.recv_timeout(FAST_INTERVAL) {
        Ok(Control::Stop) | Err(RecvTimeoutError::Disconnected) => break,
        Err(RecvTimeoutError::Timeout) => {}
      }

      on_fast_level.call(
        Ok(FastLevel {
          dbfs: load_f64(&thread_shared.fast_dbfs),
        }),
        ThreadsafeFunctionCallMode::NonBlocking,
      );
      fast_levels_sent += 1;
      if fast_levels_sent % FAST_LEVELS_PER_REPORT != 0 {
        continue;
      }

      let blocks = thread_shared.blocks_total.load(Ordering::Relaxed);
      if blocks != last_blocks {
        last_blocks = blocks;
        last_progress = Instant::now();
      }
      let mut device_error = thread_shared
        .stream_error
        .lock()
        .ok()
        .and_then(|slot| slot.clone());
      if device_error.is_none() && last_progress.elapsed() > SILENT_DEVICE_TIMEOUT {
        device_error = Some("the input device stopped delivering audio".to_string());
      }

      let failed = device_error.is_some();
      on_report.call(
        Ok(report(&thread_shared, device_error)),
        ThreadsafeFunctionCallMode::NonBlocking,
      );
      if failed {
        break;
      }
    }
  });

  if let Ok(mut slot) = RUNNING.lock() {
    *slot = Some(Running {
      shared,
      control: control_tx,
    });
  }
}

#[napi]
pub fn stop_meter() {
  stop_running();
}

fn with_shared<T>(f: impl FnOnce(&Shared) -> T) -> napi::Result<T> {
  let slot = RUNNING
    .lock()
    .map_err(|_| napi::Error::from_reason("meter state poisoned"))?;
  let running = slot
    .as_ref()
    .ok_or_else(|| napi::Error::from_reason("meter is not running"))?;
  Ok(f(&running.shared))
}

/// Starts a take on the running meter (restarts it if one is already running).
#[napi]
pub fn start_take() -> napi::Result<()> {
  with_shared(|shared| {
    shared.take_req_gen.fetch_add(1, Ordering::AcqRel);
    shared.take_req_active.store(true, Ordering::Release);
  })
}

/// Stops the running take and returns its result. Waits (briefly) for the audio thread to
/// acknowledge the stop, so the result includes every block processed before it.
#[napi]
pub fn stop_take() -> napi::Result<TakeResult> {
  let shared = RUNNING
    .lock()
    .map_err(|_| napi::Error::from_reason("meter state poisoned"))?
    .as_ref()
    .map(|running| running.shared.clone())
    .ok_or_else(|| napi::Error::from_reason("meter is not running"))?;

  let gen = shared.take_req_gen.load(Ordering::Acquire);
  shared.take_req_active.store(false, Ordering::Release);

  let deadline = Instant::now() + STOP_ACK_TIMEOUT;
  loop {
    let acknowledged = shared.take_gen.load(Ordering::Acquire) == gen
      && !shared.take_running.load(Ordering::Relaxed);
    if acknowledged || Instant::now() >= deadline {
      break;
    }
    thread::sleep(Duration::from_millis(2));
  }

  if shared.take_gen.load(Ordering::Acquire) != gen {
    // The audio thread never even started this take (stopped within one buffer).
    return Ok(TakeResult {
      max_dbfs: None,
      duration_ms: 0.0,
      clipped: false,
    });
  }
  Ok(TakeResult {
    max_dbfs: load_f64(&shared.take_max_dbfs),
    duration_ms: shared.take_blocks.load(Ordering::Relaxed) as f64 * 1000.0
      / BLOCKS_PER_SECOND as f64,
    clipped: shared.take_clipped.load(Ordering::Relaxed),
  })
}
