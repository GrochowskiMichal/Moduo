use tauri::Manager;

use crate::bundle::host::BundleHost;

/// The UI's `bundle_ack(build)`: the bundle mounted (SF-3 health check).
/// Async so the state write never runs on the main thread.
#[tauri::command]
pub async fn bundle_ack(app: tauri::AppHandle, build: u64) -> bool {
    app.state::<BundleHost>().ack(&app, build)
}
