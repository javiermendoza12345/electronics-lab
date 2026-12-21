// En Windows, sin consola detrás de la ventana en la versión final.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    electronics_lab_lib::run()
}
