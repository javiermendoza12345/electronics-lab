//! Electronics Lab de escritorio: la aplicación web dentro de la vista web del sistema y,
//! además, acceso a los puertos serie para subir programas a un Arduino real por USB y un
//! ngspice nativo para las simulaciones que no caben en el navegador, copias de seguridad en
//! una carpeta y actualizaciones firmadas.

mod backup;
mod serial;
mod spice;
mod update;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .manage(serial::SerialState::default())
        .manage(spice::SpiceState::default())
        .manage(update::UpdateState::default())
        .invoke_handler(tauri::generate_handler![
            backup::backup_folder,
            backup::backup_choose,
            backup::backup_forget,
            backup::backup_list,
            backup::backup_write,
            backup::backup_read,
            backup::backup_remove,
            backup::backup_save_as,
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
            update::update_supported,
            update::update_check,
            update::update_download,
            update::update_install,
        ])
        .run(tauri::generate_context!())
        .expect("no se pudo iniciar Electronics Lab");
}
