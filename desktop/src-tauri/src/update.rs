//! Actualizaciones de la aplicación. La versión nueva se busca en las Releases de GitHub
//! (`latest.json`) y su instalador solo se acepta si lleva la firma de la clave privada del
//! proyecto. Aquí se busca, se descarga y se instala; cuándo hacerlo lo decide la persona
//! desde la interfaz, que antes de instalar guarda los proyectos abiertos.

use serde::Serialize;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::{AppHandle, State};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

const CHECK_TIMEOUT: Duration = Duration::from_secs(20);

/// La versión nueva encontrada y, una vez descargado y verificado, su instalador.
struct Pending {
    update: Update,
    installer: Option<Vec<u8>>,
}

#[derive(Default)]
pub struct UpdateState(Mutex<Option<Pending>>);

impl UpdateState {
    fn lock(&self) -> MutexGuard<'_, Option<Pending>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[derive(Serialize)]
pub struct UpdateInfo {
    version: String,
    /// Novedades de cada versión, con el formato de `frontend/src/app/releases.json`.
    releases: serde_json::Value,
}

#[derive(Clone, Serialize)]
pub struct Progress {
    received: u64,
    total: Option<u64>,
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// Solo las versiones publicadas llevan la clave pública y la dirección donde buscar: las
/// compiladas en local o en un pull request no se actualizan solas.
fn is_configured(updater: Option<&serde_json::Value>) -> bool {
    let Some(config) = updater else { return false };
    let has_key = config["pubkey"].as_str().is_some_and(|k| !k.is_empty());
    let has_endpoint = config["endpoints"].as_array().is_some_and(|e| !e.is_empty());
    has_key && has_endpoint
}

#[tauri::command]
pub fn update_supported(app: AppHandle) -> bool {
    is_configured(app.config().plugins.0.get("updater"))
}

/// La Release sale con Windows y Linux, y macOS se añade cuando termina. Mientras el instalador
/// de este sistema no esté en `latest.json`, no hay nada que ofrecer: no es un error.
fn published_for_this_system<T>(found: tauri_plugin_updater::Result<Option<T>>) -> Result<Option<T>, String> {
    match found {
        Err(Error::TargetNotFound(_) | Error::TargetsNotFound(_)) => Ok(None),
        other => other.map_err(err),
    }
}

/// Busca una versión más nueva que la instalada; None si ya es la última.
#[tauri::command]
pub async fn update_check(app: AppHandle, state: State<'_, UpdateState>) -> Result<Option<UpdateInfo>, String> {
    let updater = app.updater_builder().timeout(CHECK_TIMEOUT).build().map_err(err)?;
    let found = published_for_this_system(updater.check().await)?;
    let info = found.as_ref().map(|u| UpdateInfo {
        version: u.version.clone(),
        releases: u.raw_json["releases"].clone(),
    });
    *state.lock() = found.map(|update| Pending { update, installer: None });
    Ok(info)
}

/// Descarga el instalador de la versión encontrada y comprueba su firma.
#[tauri::command]
pub async fn update_download(state: State<'_, UpdateState>, on_progress: Channel<Progress>) -> Result<(), String> {
    let update = state.lock().as_ref().map(|p| p.update.clone()).ok_or("No hay ninguna actualización pendiente.")?;
    let mut received = 0;
    let mut reported = 0;
    let installer = update
        .download(
            |chunk, total| {
                received += chunk as u64;
                // Un aviso cada 256 KB basta para la barra de progreso.
                if received - reported >= 256 * 1024 || Some(received) == total {
                    reported = received;
                    let _ = on_progress.send(Progress { received, total });
                }
            },
            || {},
        )
        .await
        .map_err(err)?;
    *state.lock() = Some(Pending { update, installer: Some(installer) });
    Ok(())
}

/// Instala lo descargado y reinicia. En Windows la aplicación se cierra y el instalador la
/// vuelve a abrir; en macOS y Linux se reemplaza y se reinicia aquí.
#[tauri::command]
pub async fn update_install(app: AppHandle, state: State<'_, UpdateState>, spice: State<'_, crate::spice::SpiceState>) -> Result<(), String> {
    let (update, installer) = match state.lock().as_ref() {
        Some(Pending { update, installer: Some(bytes) }) => (update.clone(), bytes.clone()),
        _ => return Err("La actualización no está descargada.".into()),
    };
    // Un ngspice en marcha tendría su ejecutable bloqueado en Windows.
    spice.stop();
    tauri::async_runtime::spawn_blocking(move || update.install(installer)).await.map_err(err)?.map_err(err)?;
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::{is_configured, published_for_this_system};
    use serde_json::json;
    use tauri_plugin_updater::Error;

    #[test]
    fn a_release_without_this_system_is_not_an_error() {
        assert_eq!(published_for_this_system::<u8>(Err(Error::TargetNotFound("darwin-aarch64".into()))), Ok(None));
        assert_eq!(published_for_this_system::<u8>(Err(Error::TargetsNotFound(vec!["darwin-aarch64-app".into()]))), Ok(None));
        assert_eq!(published_for_this_system(Ok(Some(1))), Ok(Some(1)));
        assert!(published_for_this_system::<u8>(Err(Error::ReleaseNotFound)).is_err());
    }

    #[test]
    fn only_published_builds_update_themselves() {
        assert!(!is_configured(None));
        assert!(!is_configured(Some(&json!({ "pubkey": "", "endpoints": [] }))));
        assert!(!is_configured(Some(&json!({ "pubkey": "abc", "endpoints": [] }))));
        assert!(!is_configured(Some(&json!({ "pubkey": "", "endpoints": ["https://example.com/latest.json"] }))));
        assert!(is_configured(Some(&json!({ "pubkey": "abc", "endpoints": ["https://example.com/latest.json"] }))));
    }
}
