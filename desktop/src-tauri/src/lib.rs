//! Electronics Lab de escritorio: la aplicación web dentro de la vista web del sistema y,
//! además, acceso a los puertos serie para subir programas a un Arduino real por USB y un
//! ngspice nativo para las simulaciones que no caben en el navegador.

mod serial;
mod spice;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(serial::SerialState::default())
        .manage(spice::SpiceState::default())
        .invoke_handler(tauri::generate_handler![
            serial::serial_ports,
            serial::serial_open,
            serial::serial_close,
            serial::serial_write,
            serial::serial_read,
            serial::serial_clear,
            serial::serial_signals,
            spice::ngspice_available,
            spice::ngspice_run,
            spice::ngspice_stop,
        ])
        .run(tauri::generate_context!())
        .expect("no se pudo iniciar Electronics Lab");
}
