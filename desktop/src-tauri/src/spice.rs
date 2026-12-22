//! ngspice nativo: el mismo simulador que la versión web lleva en WebAssembly, pero como
//! ejecutable del sistema, sin el límite de memoria ni de puntos del navegador. Hace falta
//! para simular radio de FM a su frecuencia real (millones de puntos).
//!
//! La netlist puede contener modelos SPICE importados por el usuario o llegados en un
//! proyecto ajeno, y ngspice sabe ejecutar comandos del sistema y leer archivos. En la web
//! lo encierra WebAssembly; aquí es `check_netlist` quien solo deja pasar lo que describe un
//! circuito. Este archivo es esa frontera: no se fía de lo que haya validado el frontend.

use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::Manager;

/// Se activa para pedir que termine la simulación en curso (van de una en una).
#[derive(Default)]
pub struct SpiceState(Arc<AtomicBool>);

impl SpiceState {
    pub fn stop(&self) {
        self.0.store(true, Ordering::SeqCst);
    }
}

const MAX_WALL_TIME: Duration = Duration::from_secs(300);
const MAX_NETLIST_BYTES: usize = 4 * 1024 * 1024;
/// Tamaño máximo del resultado: el mismo que comprueba el frontend antes de simular.
const MAX_RESULT_BYTES: u64 = 400 * 1024 * 1024;

const ALLOWED_DIRECTIVES: [&str; 18] = [
    ".end", ".op", ".tran", ".ac", ".dc", ".model", ".param", ".ic", ".nodeset", ".options", ".option", ".subckt", ".ends", ".func", ".temp",
    ".global", ".save", ".title",
];

/// Elementos que describen un circuito. Faltan a propósito `A` (XSPICE: algunos modelos
/// abren archivos o lanzan procesos) y `N` (modelos compilados OSDI).
const ALLOWED_ELEMENTS: &str = "bcdefghijklmoqrstuvwxz";

/// Rechaza todo lo que no sea la descripción de un circuito.
fn check_netlist(netlist: &str) -> Result<(), String> {
    let reject = |n: usize, why: &str| Err(format!("Línea {}: {why}.", n + 1));
    if netlist.len() > MAX_NETLIST_BYTES {
        return Err("La netlist es demasiado grande.".into());
    }
    let mut compact = String::with_capacity(netlist.len());
    for (n, raw) in netlist.split('\n').enumerate() {
        if raw.chars().any(|c| c.is_control() && c != '\t') {
            return reject(n, "contiene caracteres de control");
        }
        let line = raw.trim().to_lowercase();
        // La primera línea es el título; `*ng_script` la convertiría en un guion de comandos.
        if n == 0 {
            if !line.starts_with("* ") {
                return reject(n, "el título debe ser un comentario");
            }
            continue;
        }
        let Some(first) = line.chars().next() else { continue };
        match first {
            // `*#` no es un comentario: ngspice ejecuta lo que sigue como un comando.
            '*' if line.starts_with("*#") => return reject(n, "los comandos no están permitidos"),
            '*' => continue,
            '.' => {
                let directive = line.split_whitespace().next().unwrap_or("");
                if !ALLOWED_DIRECTIVES.contains(&directive) {
                    return reject(n, &format!("la directiva {directive} no está permitida"));
                }
            }
            '+' => {}
            c if ALLOWED_ELEMENTS.contains(c) => {}
            _ => return reject(n, "elemento no permitido"),
        }
        // Sin espacios, comentarios de fin de línea ni saltos de continuación, para que el
        // nombre y el `=` de un parámetro queden juntos aunque vengan partidos.
        let code = line.split([';', '$']).next().unwrap_or("");
        if first != '+' {
            compact.push('\n');
        }
        compact.extend(code.trim_start_matches('+').chars().filter(|c| !c.is_whitespace()));
    }
    // Fuentes y modelos que leen su valor de un archivo.
    if compact.contains("file=") {
        return Err("No se permite leer archivos desde la netlist.".into());
    }
    Ok(())
}

fn program_name() -> &'static str {
    if cfg!(windows) {
        "ngspice.exe"
    } else {
        "ngspice"
    }
}

/// El ngspice que viene con la aplicación; None si esta compilación no lo incluye.
fn find_ngspice(app: &tauri::AppHandle) -> Option<PathBuf> {
    let path = app.path().resource_dir().ok()?.join("ngspice").join(program_name());
    path.is_file().then_some(path)
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// ¿Trae esta compilación ngspice nativo?
#[tauri::command]
pub fn ngspice_available(app: tauri::AppHandle) -> bool {
    find_ngspice(&app).is_some()
}

/// Simula la netlist. Devuelve la longitud del registro (4 bytes, little endian), el
/// registro de ngspice en UTF-8 y el archivo de resultados tal cual (formato «raw» binario).
#[tauri::command]
pub async fn ngspice_run(app: tauri::AppHandle, state: tauri::State<'_, SpiceState>, netlist: String) -> Result<tauri::ipc::Response, String> {
    check_netlist(&netlist)?;
    let program = find_ngspice(&app).ok_or("Esta instalación no incluye ngspice nativo.")?;
    let cancel = Arc::clone(&state.0);
    cancel.store(false, Ordering::SeqCst);
    let bytes = tauri::async_runtime::spawn_blocking(move || simulate(&program, &netlist, &cancel)).await.map_err(err)??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn ngspice_stop(state: tauri::State<'_, SpiceState>) {
    state.stop();
}

fn simulate(program: &Path, netlist: &str, cancel: &AtomicBool) -> Result<Vec<u8>, String> {
    // Carpeta propia que se borra al salir, también si algo falla.
    let dir = tempfile::Builder::new().prefix("electronics-lab-").tempdir().map_err(err)?;
    let [deck, raw, log] = ["circuito.cir", "resultado.raw", "registro.txt"].map(|f| dir.path().join(f));
    fs::write(&deck, netlist).map_err(err)?;
    let log_file = File::create(&log).map_err(err)?;

    let mut command = Command::new(program);
    // -n: sin archivos .spiceinit; -b: por lotes; -r: resultados binarios.
    command.arg("-n").arg("-b").arg("-r").arg(&raw).arg(&deck).current_dir(dir.path());
    command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(log_file);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command.spawn().map_err(|e| format!("No se pudo iniciar ngspice: {e}"))?;

    let started = Instant::now();
    let problem = loop {
        match child.try_wait() {
            Ok(Some(_)) => break None,
            Ok(None) => {}
            Err(e) => break Some(err(e)),
        }
        if cancel.load(Ordering::SeqCst) {
            break Some("Simulación detenida por el usuario.".to_string());
        }
        if started.elapsed() > MAX_WALL_TIME {
            break Some(format!("La simulación superó el límite de {} s.", MAX_WALL_TIME.as_secs()));
        }
        if fs::metadata(&raw).map(|m| m.len()).unwrap_or(0) > MAX_RESULT_BYTES {
            break Some("El resultado es demasiado grande: reduce el tiempo final o aumenta el paso.".to_string());
        }
        std::thread::sleep(Duration::from_millis(10));
    };
    if let Some(problem) = problem {
        let _ = child.kill();
        let _ = child.wait();
        return Err(problem);
    }

    let log_bytes = fs::read(&log).map_err(err)?;
    let log_text = String::from_utf8_lossy(&log_bytes);
    // Sin archivo de resultados el registro explica por qué: lo interpreta el frontend.
    let raw_bytes = fs::read(&raw).unwrap_or_default();
    let mut out = Vec::with_capacity(4 + log_text.len() + raw_bytes.len());
    out.extend_from_slice(&(log_text.len() as u32).to_le_bytes());
    out.extend_from_slice(log_text.as_bytes());
    out.extend_from_slice(&raw_bytes);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    const RC: &str = "* RC\nV1 in 0 DC 5\nR1 in out 1k\nC1 out 0 1u IC=0\n.tran 10u 5m 0 10u uic\n.save v(out)\n.end";

    #[test]
    fn accepts_a_circuit_with_models_and_subcircuits() {
        assert_eq!(check_netlist(RC), Ok(()));
        let parts = "* piezas\nX1 a 0 ELAB\n.subckt ELAB p n\nD1 p n DX\n+ area=1\n.model DX D(IS=1n)\n* comentario\n\n.ends\nB1 n_profile 0 V=v(a)\n.op\n.end";
        assert_eq!(check_netlist(parts), Ok(()));
    }

    #[test]
    fn rejects_commands_and_files() {
        for line in [
            ".control",
            "  .CONTROL",
            ".include /etc/passwd",
            ".lib otra.lib",
            ".inc x",
            ".csparam a=1",
            "*# shell touch /tmp/x",
            "  *#shell ls",
            "shell ls\u{b}x",
            "A1 %v([a]) filesrc",
            "N1 a 0 modelo",
            "V1 a 0 pwl file=\"/etc/passwd\"",
            "V1 a 0 pwl\n+ FILE = datos.txt",
            "V1 a 0 pwl file ; nota\n* otra\n+\n+ = datos.txt",
            "V1 a 0 dc 0 wavefile=x",
            "R1 a 0 1\r.control",
        ] {
            let netlist = format!("* t\n{line}\n.end");
            assert!(check_netlist(&netlist).is_err(), "{line}");
        }
    }

    #[test]
    fn rejects_a_title_that_is_a_script() {
        for title in ["*ng_script", ".control", "", "*# shell ls"] {
            assert!(check_netlist(&format!("{title}\nR1 a 0 1\n.end")).is_err(), "{title}");
        }
    }

    /// Con el ejecutable preparado por engines-build/ngspice/native.sh.
    fn bundled() -> Option<PathBuf> {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("ngspice").join(program_name());
        path.is_file().then_some(path)
    }

    #[test]
    fn simulates_with_the_bundled_ngspice() {
        let Some(program) = bundled() else { return };
        let out = simulate(&program, RC, &AtomicBool::new(false)).unwrap();
        let log = u32::from_le_bytes([out[0], out[1], out[2], out[3]]) as usize;
        let header = String::from_utf8_lossy(&out[4 + log..4 + log + 400.min(out.len() - 4 - log)]).to_string();
        assert!(header.contains("Plotname: Transient Analysis"), "{header}");
        assert!(header.contains("No. Variables: 2"), "{header}");
    }

    #[test]
    fn stops_when_asked() {
        let Some(program) = bundled() else { return };
        let long = RC.replace("5m", "50");
        let result = simulate(&program, &long, &AtomicBool::new(true));
        assert_eq!(result, Err("Simulación detenida por el usuario.".to_string()));
    }
}
