//! Puerto serie para la subida STK500 (el protocolo vive en el frontend, en
//! `frontend/src/hardware/stk500.ts`). Aquí solo hay lo que la vista web no puede hacer:
//! listar puertos, abrir uno, leer y escribir bytes y mover las líneas DTR/RTS.

use serde::Serialize;
use serialport::{SerialPort, SerialPortType};
use std::io::{ErrorKind, Read, Write};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Un solo puerto abierto a la vez: la subida es una operación exclusiva.
#[derive(Default)]
pub struct SerialState(Mutex<Option<Box<dyn SerialPort>>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortInfo {
    path: String,
    label: String,
    likely_arduino: bool,
}

/// Fabricantes USB de Arduino y de los adaptadores USB-serie de sus clones.
const ARDUINO_VIDS: [u16; 5] = [0x2341, 0x2a03, 0x1a86, 0x0403, 0x10c4];

fn describe(name: &str, kind: &SerialPortType) -> PortInfo {
    match kind {
        SerialPortType::UsbPort(usb) => {
            let product = usb
                .product
                .clone()
                .or_else(|| usb.manufacturer.clone())
                .unwrap_or_else(|| format!("USB {:04x}:{:04x}", usb.vid, usb.pid));
            PortInfo {
                path: name.to_string(),
                label: format!("{product} ({name})"),
                likely_arduino: ARDUINO_VIDS.contains(&usb.vid),
            }
        }
        _ => PortInfo { path: name.to_string(), label: name.to_string(), likely_arduino: false },
    }
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn with_port<T>(state: &SerialState, f: impl FnOnce(&mut Box<dyn SerialPort>) -> Result<T, String>) -> Result<T, String> {
    let mut guard = state.0.lock().map_err(err)?;
    let port = guard.as_mut().ok_or_else(|| "El puerto no está abierto.".to_string())?;
    f(port)
}

#[tauri::command]
pub fn serial_ports() -> Result<Vec<PortInfo>, String> {
    let mut ports: Vec<PortInfo> = serialport::available_ports().map_err(err)?.iter().map(|p| describe(&p.port_name, &p.port_type)).collect();
    // Primero lo que parece un Arduino.
    ports.sort_by_key(|p| !p.likely_arduino);
    Ok(ports)
}

#[tauri::command]
pub async fn serial_open(state: tauri::State<'_, SerialState>, path: String, baud_rate: u32) -> Result<(), String> {
    let mut guard = state.0.lock().map_err(err)?;
    *guard = None; // cierra el anterior, si lo había
    let port = serialport::new(&path, baud_rate).timeout(Duration::from_millis(50)).open().map_err(|e| format!("{path}: {e}"))?;
    *guard = Some(port);
    Ok(())
}

#[tauri::command]
pub async fn serial_close(state: tauri::State<'_, SerialState>) -> Result<(), String> {
    *state.0.lock().map_err(err)? = None;
    Ok(())
}

#[tauri::command]
pub async fn serial_write(state: tauri::State<'_, SerialState>, data: Vec<u8>) -> Result<(), String> {
    with_port(&state, |port| {
        port.write_all(&data).map_err(err)?;
        port.flush().map_err(err)
    })
}

/// Hasta `max` bytes; vuelve con lo que haya en cuanto llega algo o se acaba el tiempo.
#[tauri::command]
pub async fn serial_read(state: tauri::State<'_, SerialState>, max: usize, timeout_ms: u64) -> Result<Vec<u8>, String> {
    let deadline = Instant::now() + Duration::from_millis(timeout_ms.min(5000));
    let mut buf = vec![0u8; max.clamp(1, 4096)];
    loop {
        let got = with_port(&state, |port| match port.read(&mut buf) {
            Ok(n) => Ok(n),
            Err(e) if e.kind() == ErrorKind::TimedOut => Ok(0),
            Err(e) => Err(err(e)),
        })?;
        if got > 0 {
            return Ok(buf[..got].to_vec());
        }
        if Instant::now() >= deadline {
            return Ok(Vec::new());
        }
    }
}

#[tauri::command]
pub async fn serial_clear(state: tauri::State<'_, SerialState>) -> Result<(), String> {
    std::thread::sleep(Duration::from_millis(20));
    with_port(&state, |port| port.clear(serialport::ClearBuffer::Input).map_err(err))
}

#[tauri::command]
pub async fn serial_signals(state: tauri::State<'_, SerialState>, dtr: bool, rts: bool) -> Result<(), String> {
    with_port(&state, |port| {
        port.write_data_terminal_ready(dtr).map_err(err)?;
        port.write_request_to_send(rts).map_err(err)
    })
}
