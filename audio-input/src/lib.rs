use napi::threadsafe_function::{ThreadsafeFunction, ThreadsafeFunctionCallMode};
use napi_derive::napi;
use std::net::UdpSocket;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;

// Un booléen atomique global : thread-safe par nature, pas besoin de static mut ni d'unsafe !
static IS_RUNNING: AtomicBool = AtomicBool::new(false);

#[napi]
pub fn start_audio_stream(
    esp_ip: String,
    num_leds: i32,
    // On ajoute un callback qui prend un nombre (f32) et le renvoie à TypeScript
    callback: ThreadsafeFunction<f32>,
) -> Result<(), napi::Error> {
    if IS_RUNNING.load(Ordering::SeqCst) {
        return Ok(());
    }
    IS_RUNNING.store(true, Ordering::SeqCst);

    // 1. Initialisation UDP
    let socket = UdpSocket::bind("0.0.0.0:0").map_err(|e| {
        napi::Error::from_reason(format!("Erreur liaison socket UDP : {}", e))
    })?;
    
    let target_addr = format!("{}:21324", esp_ip);
    socket.connect(&target_addr).map_err(|e| {
        napi::Error::from_reason(format!("Erreur connexion UDP vers ESP32 : {}", e))
    })?;

    // 2. Thread audio
    thread::spawn(move || {
        use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};

        let host = cpal::default_host();
        let device = match host.default_input_device() {
            Some(d) => d,
            None => return,
        };

        let config = match device.default_input_config() {
            Ok(c) => c.config(),
            Err(_) => return,
        };

        let err_fn = |_err| {};

        let stream = device.build_input_stream(
            config,
            move |data: &[f32], _: &cpal::InputCallbackInfo| {
                if !IS_RUNNING.load(Ordering::SeqCst) {
                    return;
                }

                // Calcul du volume RMS
                let sum_squares: f32 = data.iter().map(|&x| x * x).sum();
                let rms = (sum_squares / data.len() as f32).sqrt();

                // Transmission de la valeur RMS vers TypeScript via le callback en mode Non-Bloquant
                callback.call(Ok(rms), ThreadsafeFunctionCallMode::NonBlocking);

                // Mappage LED et envoi UDP WLED
                let leds_to_light = ((rms * 5.0 * num_leds as f32) as i32).clamp(0, num_leds);
                let mut packet = vec![2u8, 2u8];
                let num_leds_usize = num_leds as usize;

                for i in 0..num_leds_usize {
                    if (i as i32) < leds_to_light {
                        let ratio = i as f32 / num_leds_usize.max(1) as f32;
                        let r = (ratio * 255.0) as u8;
                        let g = ((1.0 - ratio) * 255.0) as u8;
                        let b = 128u8;
                        packet.extend_from_slice(&[r, g, b]);
                    } else {
                        packet.extend_from_slice(&[0, 0, 0]);
                    }
                }

                let _ = socket.send(&packet);
            },
            err_fn,
            None,
        );

        if let Ok(stream) = stream {
            let _ = stream.play();
            while IS_RUNNING.load(Ordering::SeqCst) {
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
        }
    });

    Ok(())
}

#[napi]
pub fn stop_audio_stream() -> Result<(), napi::Error> {
    IS_RUNNING.store(false, Ordering::SeqCst);
    Ok(())
}