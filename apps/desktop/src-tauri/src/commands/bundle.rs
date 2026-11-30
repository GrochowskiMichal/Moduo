use tauri::Manager;

use crate::bundle::host::{ApplyResult, BundleCheckResult, BundleHost, BundleStatus};

/// The UI's `bundle_ack(build)`: the bundle mounted (SF-3 health check).
/// Async so the state write never runs on the main thread.
#[tauri::command]
pub async fn bundle_ack(app: tauri::AppHandle, build: u64) -> bool {
    app.state::<BundleHost>().ack(&app, build)
}

/// The UI's `bundle_check()`, 8 s after launch and hourly (SF-5): ask the
/// update server, then download, verify and install a newer bundle as the
/// pending build.
#[tauri::command]
pub async fn bundle_check(app: tauri::AppHandle) -> BundleCheckResult {
    app.state::<BundleHost>().check(&app).await
}

/// The UI's `bundle_apply()` at an apply moment (Reload, the window hidden):
/// switch to the pending build, or off a revoked one, and reload the page.
/// The directory checks run on a blocking thread.
#[tauri::command]
pub async fn bundle_apply(app: tauri::AppHandle) -> ApplyResult {
    let applied =
        tauri::async_runtime::spawn_blocking(move || app.state::<BundleHost>().apply(&app))
            .await
            .unwrap_or(false);
    ApplyResult { applied }
}

/// The shell's version and the active and pending UI builds, for About.
#[tauri::command]
pub async fn bundle_status(app: tauri::AppHandle) -> Result<BundleStatus, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<BundleHost>().status(&app))
        .await
        .map_err(|e| e.to_string())
}
