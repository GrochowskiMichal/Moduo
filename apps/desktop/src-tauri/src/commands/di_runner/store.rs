//! The project folder per D.I., picked natively and kept on this computer
//! (`di-runner.json` in the app data folder), and the Claude seat per D.I.
//! (`di-runner-seats.json` beside it).

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Runtime};

use super::paths::{validate_folder, write_private};

/// The project folder per D.I., picked natively and kept on this computer.
pub(crate) fn folders_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    use tauri::Manager;
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("moduo");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("di-runner.json"))
}

/// The seat per D.I., beside the folders.
pub(crate) fn seats_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    Ok(folders_path(app)?.with_file_name("di-runner-seats.json"))
}

/// The picked folders; none before the first pick. A corrupt file is an error,
/// never "nothing picked" read over the person's choice.
pub fn read_folders(path: &Path) -> Result<HashMap<String, String>, String> {
    match std::fs::read_to_string(path) {
        Ok(s) => serde_json::from_str(&s).map_err(|e| format!("Couldn't read the project folders: {e}")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(HashMap::new()),
        Err(e) => Err(format!("Couldn't read the project folders: {e}")),
    }
}

pub fn write_folders(path: &Path, folders: &HashMap<String, String>) -> Result<(), String> {
    // Path-safe: `path` is `folders_path` (the app data folder plus a fixed
    // name); no webview value is part of it, nor of the sibling temp file.
    let tmp = path.with_extension("json.tmp");
    let _ = std::fs::remove_file(&tmp);
    let body = serde_json::to_string(folders).map_err(|e| e.to_string())?;
    write_private(&tmp, &body).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, path).map_err(|e| e.to_string())
}

/// The D.I.'s project folder when one was picked and is still usable (a folder
/// since moved or renamed reads as none).
pub fn stored_folder(path: &Path, di_id: &str) -> Result<Option<PathBuf>, String> {
    Ok(read_folders(path)?.get(di_id).and_then(|d| validate_folder(d).ok()))
}

/// The picked seats; none before the first pick. A corrupt file is an error.
pub fn read_seats(path: &Path) -> Result<HashMap<String, String>, String> {
    match std::fs::read_to_string(path) {
        Ok(s) => serde_json::from_str(&s).map_err(|e| format!("Couldn't read the seats: {e}")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(HashMap::new()),
        Err(e) => Err(format!("Couldn't read the seats: {e}")),
    }
}

pub fn write_seats(path: &Path, seats: &HashMap<String, String>) -> Result<(), String> {
    write_folders(path, seats)
}

/// The D.I.'s seat id; "default" when none was picked or the stored one is bad.
pub fn stored_seat(path: &Path, di_id: &str) -> Result<String, String> {
    Ok(read_seats(path)?
        .get(di_id)
        .filter(|s| crate::commands::claude_seats::is_seat_id(s))
        .cloned()
        .unwrap_or_else(|| "default".to_string()))
}
