//! Copias de seguridad en una carpeta del equipo. La carpeta la elige la persona en el
//! diálogo del sistema y se recuerda aquí: la interfaz nunca manda una ruta, solo nombres de
//! copia, y todo lo que no tenga la forma de `is_backup_name` se rechaza.

use std::fs;
use std::path::{Path, PathBuf};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, Window};
use tauri_plugin_dialog::DialogExt;

const PREFIX: &str = "electronics-lab-";
const SUFFIX: &str = ".elab.gz";

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// `electronics-lab-AAAA-MM-DD-HHMMSS-equipo.elab.gz` (frontend/src/app/backup-folder.ts).
fn is_backup_name(name: &str) -> bool {
    let Some(middle) = name.strip_prefix(PREFIX).and_then(|n| n.strip_suffix(SUFFIX)) else { return false };
    middle.len() == "2026-12-22-093000-a1b2c3".len() && middle.bytes().all(|b| b.is_ascii_digit() || b.is_ascii_lowercase() || b == b'-')
}

/// Archivo donde se recuerda la carpeta elegida.
fn memory(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_config_dir().map_err(err)?.join("carpeta-de-copias.txt"))
}

fn chosen(app: &AppHandle) -> Result<Option<PathBuf>, String> {
    match fs::read_to_string(memory(app)?) {
        Ok(path) => Ok(Some(PathBuf::from(path))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(err(e)),
    }
}

/// Ruta de una copia dentro de la carpeta elegida.
fn target(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    if !is_backup_name(name) {
        return Err("Nombre de copia no válido.".into());
    }
    Ok(chosen(app)?.ok_or("No hay ninguna carpeta elegida.")?.join(name))
}

/// Escribe aparte y renombra al final: nunca queda una copia a medias con nombre de copia.
fn write_whole(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let folder = path.parent().ok_or("Ruta no válida.")?;
    let mut file = tempfile::Builder::new().prefix(".copia-").tempfile_in(folder).map_err(err)?;
    std::io::Write::write_all(&mut file, bytes).map_err(err)?;
    file.as_file().sync_all().map_err(err)?;
    file.persist(path).map_err(err)?;
    Ok(())
}

/// El nombre viaja en una cabecera y la copia, en binario, en el cuerpo.
fn name_and_bytes(request: &Request<'_>) -> Result<(String, Vec<u8>), String> {
    let name = request.headers().get("name").and_then(|n| n.to_str().ok()).ok_or("Falta el nombre.")?;
    match request.body() {
        InvokeBody::Raw(bytes) => Ok((name.to_string(), bytes.clone())),
        InvokeBody::Json(_) => Err("Falta el contenido.".into()),
    }
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(err)?
}

#[tauri::command]
pub fn backup_folder(app: AppHandle) -> Result<Option<String>, String> {
    Ok(chosen(&app)?.map(|p| p.display().to_string()))
}

/// Abre el selector de carpetas y recuerda la elegida; None si se cancela.
fn choose(app: &AppHandle, window: &Window, title: String) -> Result<Option<String>, String> {
    let Some(picked) = app.dialog().file().set_parent(window).set_title(title).blocking_pick_folder() else { return Ok(None) };
    let path = picked.into_path().map_err(err)?;
    let path = path.to_str().ok_or("La ruta de la carpeta tiene caracteres no válidos.")?.to_string();
    let memory = memory(app)?;
    if let Some(parent) = memory.parent() {
        fs::create_dir_all(parent).map_err(err)?;
    }
    fs::write(memory, &path).map_err(err)?;
    Ok(Some(path))
}

fn list(app: &AppHandle) -> Result<Vec<String>, String> {
    let folder = chosen(app)?.ok_or("No hay ninguna carpeta elegida.")?;
    let entries = fs::read_dir(folder).map_err(err)?;
    Ok(entries.filter_map(|e| e.ok()?.file_name().into_string().ok()).filter(|n| is_backup_name(n)).collect())
}

fn read(app: &AppHandle, name: &str) -> Result<Response, String> {
    fs::read(target(app, name)?).map(Response::new).map_err(err)
}

fn remove(app: &AppHandle, name: &str) -> Result<(), String> {
    fs::remove_file(target(app, name)?).map_err(err)
}

/// «Guardar como…»; false si se cancela.
fn save_as(app: &AppHandle, window: &Window, name: String, bytes: &[u8]) -> Result<bool, String> {
    let Some(picked) = app.dialog().file().set_parent(window).set_file_name(name).blocking_save_file() else { return Ok(false) };
    write_whole(&picked.into_path().map_err(err)?, bytes)?;
    Ok(true)
}

#[tauri::command]
pub async fn backup_choose(app: AppHandle, window: Window, title: String) -> Result<Option<String>, String> {
    blocking(move || choose(&app, &window, title)).await
}

#[tauri::command]
pub fn backup_forget(app: AppHandle) -> Result<(), String> {
    match fs::remove_file(memory(&app)?) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(err(e)),
        _ => Ok(()),
    }
}

#[tauri::command]
pub async fn backup_list(app: AppHandle) -> Result<Vec<String>, String> {
    blocking(move || list(&app)).await
}

#[tauri::command]
pub async fn backup_write(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let (name, bytes) = name_and_bytes(&request)?;
    blocking(move || write_whole(&target(&app, &name)?, &bytes)).await
}

#[tauri::command]
pub async fn backup_read(app: AppHandle, name: String) -> Result<Response, String> {
    blocking(move || read(&app, &name)).await
}

#[tauri::command]
pub async fn backup_remove(app: AppHandle, name: String) -> Result<(), String> {
    blocking(move || remove(&app, &name)).await
}

#[tauri::command]
pub async fn backup_save_as(app: AppHandle, window: Window, request: Request<'_>) -> Result<bool, String> {
    let (name, bytes) = name_and_bytes(&request)?;
    blocking(move || save_as(&app, &window, name, &bytes)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_backup_names_reach_the_folder() {
        assert!(is_backup_name("electronics-lab-2026-12-22-093000-a1b2c3.elab.gz"));
        for bad in ["", "fotos.zip", "electronics-lab-.elab.gz", "electronics-lab-../../../../../etc/pas.elab.gz", "../electronics-lab-2026-12-22-093000-a1b2c3.elab.gz", "electronics-lab-2026-12-22-093000-a1b2/3.elab.gz", "electronics-lab-2026-12-22-093000-a1b2\\3.elab.gz"] {
            assert!(!is_backup_name(bad), "{bad}");
        }
    }

    #[test]
    fn a_backup_replaces_the_file_and_leaves_nothing_else() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("copia.elab.gz");
        write_whole(&path, b"uno").unwrap();
        write_whole(&path, b"dos").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"dos");
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }
}
