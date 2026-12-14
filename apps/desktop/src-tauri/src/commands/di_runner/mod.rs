//! ANW-16 (specs/anw-v1.md decisions 22–23; AC23, AC24): the desktop runner's
//! Rust half. It launches the person's own `claude` headless, streams its
//! stream-json lines back as Tauri events and kills it on stop or timeout.
//!
//! What it never does: read Claude Code's own config folder or login, call a
//! Claude endpoint, or pass the session any tool but Moduo's connector (plus
//! read tools in a project folder the person chose). The runner key (a
//! D.I.-bound Moduo API key) lives in the OS keychain and reaches `claude`
//! only through a temp MCP config readable by this user, deleted after the run.
//!
//! The webview is not trusted with where the key goes or what the session may
//! read: the connector address is this build's Moduo (`mcp_url_for`), and the
//! project folder is the one the person picked in a native dialog, kept here
//! (`di-runner.json` in the app data folder); the webview only says whether
//! this wake may use it (only the person's own instructions may).

mod paths;
mod store;
#[cfg(test)]
mod tests;

pub use paths::{find_claude, validate_folder};
pub(crate) use paths::{new_config_path, resolve_claude, validate_claude_path, write_private};
pub use store::{read_folders, read_seats, stored_folder, stored_seat, write_folders, write_seats};
pub(crate) use store::{folders_path, seats_path};

use crate::commands::claude_seats;

use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::collections::VecDeque;
use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Runtime, State};

pub const LINE_EVENT: &str = "di-runner://line";
pub const EXIT_EVENT: &str = "di-runner://exit";
pub(crate) const KEYCHAIN_SERVICE: &str = "app.moduo.di-runner";
const MAX_PROMPT: usize = 20_000;
const MAX_TIMEOUT_MINUTES: u32 = 120;
const MIN_TIMEOUT_MINUTES: u32 = 1;

/// A live run: its process and the temp config holding the runner key.
struct RunHandle {
    child: Arc<Mutex<Child>>,
    config: PathBuf,
}

/// Live runs by run id.
#[derive(Default)]
pub struct DiRunnerState {
    runs: Arc<Mutex<HashMap<String, RunHandle>>>,
}

impl DiRunnerState {
    /// The app is quitting: every run's process is killed and its config
    /// (with the runner key) deleted. The server ends the runs on the next
    /// start (`anw_op_runner_reset`) or when the heartbeat stops.
    pub fn kill_all(&self) {
        let Ok(mut runs) = self.runs.lock() else { return };
        for (_, run) in runs.drain() {
            if let Ok(mut c) = run.child.lock() {
                let _ = c.kill();
                let _ = c.wait();
            }
            // Path-safe: `run.config` is from `new_config_path`.
            let _ = std::fs::remove_file(&run.config);
        }
    }
}

/// Waits for the process, killing it at the deadline. Wall-clock time, so a
/// Mac asleep past the deadline still counts. Returns (exit code, timed out).
pub fn supervise(child: &Arc<Mutex<Child>>, deadline: SystemTime) -> (Option<i32>, bool) {
    loop {
        let status = child.lock().ok().and_then(|mut c| c.try_wait().ok().flatten());
        if let Some(s) = status {
            return (s.code(), false);
        }
        if SystemTime::now() >= deadline {
            if let Ok(mut c) = child.lock() {
                let _ = c.kill();
                let _ = c.wait();
            }
            return (None, true);
        }
        std::thread::sleep(Duration::from_millis(250));
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartRequest {
    pub run_id: String,
    pub di_id: String,
    pub wake_id: String,
    pub prompt: String,
    pub resume_session_id: Option<String>,
    /// The wake is the person's own instruction: the session may read the
    /// project folder they picked (none for requests from other people).
    #[serde(default)]
    pub use_project_folder: bool,
    pub timeout_minutes: u32,
    pub claude_path: Option<String>,
    /// The Claude seat's id ("default" or "account<n>"), never a path.
    #[serde(default)]
    pub seat: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub effort: Option<String>,
    /// For the missing-seat message.
    #[serde(default)]
    pub agent_name: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinePayload {
    pub run_id: String,
    pub line: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExitPayload {
    pub run_id: String,
    pub code: Option<i32>,
    pub timed_out: bool,
    pub killed: bool,
    /// The last lines Claude Code wrote to stderr, when it failed.
    pub error: Option<String>,
}

pub(crate) fn is_uuid(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 36
        && b.iter().enumerate().all(|(i, c)| match i {
            8 | 13 | 18 | 23 => *c == b'-',
            _ => c.is_ascii_hexdigit(),
        })
}

/// Starts with a letter or digit, so it can never be read as a `claude` flag;
/// only letters, digits, `-` and `_`, so never a path separator, `.` or `..`.
pub(crate) fn is_session_id(s: &str) -> bool {
    (1..=100).contains(&s.len())
        && s.as_bytes()[0].is_ascii_alphanumeric()
        && s.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}


const PRODUCTION_SUPABASE_HOST: &str = "wtoonrvuqumihpkbvwvs.supabase.co";
const PRODUCTION_MCP_URL: &str = "https://mcp.moduo.app";

/// The connector address for this build's Moduo, never the webview's word:
/// production's is mcp.moduo.app (as `apps/app/src/lib/mcp-endpoint.ts`),
/// another Supabase project its moduo-mcp function, and the local stack only
/// in a debug build.
pub fn mcp_url_for(supabase_url: &str, debug: bool) -> Result<String, String> {
    let bad = || "This build has no Moduo connector address.".to_string();
    let base = supabase_url.trim().trim_end_matches('/');
    let url = url::Url::parse(base).map_err(|_| bad())?;
    let host = url.host_str().ok_or_else(bad)?;
    if url.username() != "" || url.password().is_some() || url.query().is_some() || url.path() != "/" {
        return Err(bad());
    }
    match url.scheme() {
        "https" if host == PRODUCTION_SUPABASE_HOST => Ok(PRODUCTION_MCP_URL.to_string()),
        "https" if host.ends_with(".supabase.co") => Ok(format!("{base}/functions/v1/moduo-mcp")),
        "http" if debug && (host == "127.0.0.1" || host == "localhost") => {
            Ok(format!("{base}/functions/v1/moduo-mcp"))
        }
        _ => Err(bad()),
    }
}


const MODELS: [&str; 4] = ["auto", "opus", "sonnet", "haiku"];
const EFFORTS: [&str; 4] = ["auto", "low", "medium", "high"];

/// A seat id and an agent name, as a start or a Take over sends them.
pub(crate) fn validate_seat(seat: Option<&str>, agent_name: Option<&str>) -> Result<(), String> {
    if seat.is_some_and(|s| !claude_seats::is_seat_id(s)) {
        return Err("That isn't a seat.".into());
    }
    if let Some(n) = agent_name {
        if n.trim().is_empty() || n.chars().count() > 60 || n.chars().any(char::is_control) {
            return Err("That isn't an agent name.".into());
        }
    }
    Ok(())
}

/// The seat's CLAUDE_CONFIG_DIR: None for Default; a missing one fails.
pub fn resolve_seat(seat: Option<&str>, agent: Option<&str>, home: Option<&Path>) -> Result<Option<PathBuf>, String> {
    claude_seats::seat_config_dir(home, seat.unwrap_or("default"), agent.unwrap_or("This agent"))
}

/// Runs `claude` on the seat; Default removes an inherited profile.
pub fn apply_seat(cmd: &mut Command, seat: Option<&Path>) {
    match seat {
        Some(p) => cmd.env("CLAUDE_CONFIG_DIR", p),
        None => cmd.env_remove("CLAUDE_CONFIG_DIR"),
    };
}

/// Validates every input of a start (`.claude/rules/desktop-rust.md`).
pub fn validate(req: &StartRequest) -> Result<(), String> {
    if !is_uuid(&req.run_id) || !is_uuid(&req.di_id) || !is_uuid(&req.wake_id) {
        return Err("Run, D.I. and wake ids must be UUIDs.".into());
    }
    if req.prompt.trim().is_empty() || req.prompt.len() > MAX_PROMPT {
        return Err("The first message must be 1 to 20000 bytes.".into());
    }
    if let Some(s) = &req.resume_session_id {
        if !is_session_id(s) {
            return Err("That isn't a session id.".into());
        }
    }
    if !(MIN_TIMEOUT_MINUTES..=MAX_TIMEOUT_MINUTES).contains(&req.timeout_minutes) {
        return Err("The timeout must be 1 to 120 minutes.".into());
    }
    if req.model.as_deref().is_some_and(|m| !MODELS.contains(&m)) {
        return Err("That isn't a model.".into());
    }
    if req.effort.as_deref().is_some_and(|e| !EFFORTS.contains(&e)) {
        return Err("That isn't an effort.".into());
    }
    validate_seat(req.seat.as_deref(), req.agent_name.as_deref())?;
    validate_claude_path(req.claude_path.as_deref()).map(|_| ())
}


/// The MCP config: only Moduo's connector, with the runner key and the wake.
pub fn mcp_config(url: &str, key: &str, wake_id: &str) -> serde_json::Value {
    serde_json::json!({
        "mcpServers": {
            "moduo": {
                "type": "http",
                "url": url,
                "headers": {
                    "Authorization": format!("Bearer {key}"),
                    "x-moduo-wake-id": wake_id,
                }
            }
        }
    })
}

/// The `claude` arguments (flags confirmed against `claude --help`, 2.1.x):
/// headless, stream-json, only the Moduo connector, and nothing that isn't
/// allowed up front runs (`--permission-mode dontAsk`). With a project folder,
/// the read tools come in, allowed only inside that folder (a Read rule also
/// governs Glob and Grep).
pub fn build_args(req: &StartRequest, mcp_config_path: &Path, folder: Option<&Path>) -> Vec<String> {
    let mut args: Vec<String> = vec![
        "-p".into(),
        req.prompt.clone(),
        "--output-format".into(),
        "stream-json".into(),
        "--verbose".into(),
        "--mcp-config".into(),
        mcp_config_path.to_string_lossy().into_owned(),
        "--strict-mcp-config".into(),
        "--permission-mode".into(),
        "dontAsk".into(),
    ];
    match folder {
        Some(dir) => {
            let dir = dir.to_string_lossy();
            let dir = dir.trim_end_matches('/');
            args.extend(["--tools".into(), "Read,Glob,Grep".into()]);
            // "//" marks an absolute path in a permission rule.
            args.extend(["--allowedTools".into(), format!("mcp__moduo__*,Read(/{dir}/**)")]);
            args.extend(["--add-dir".into(), dir.to_string()]);
        }
        None => {
            args.extend(["--tools".into(), String::new()]);
            args.extend(["--allowedTools".into(), "mcp__moduo__*".into()]);
        }
    }
    if let Some(s) = &req.resume_session_id {
        args.extend(["--resume".into(), s.clone()]);
    }
    for (name, v) in [("--model", &req.model), ("--effort", &req.effort)] {
        if let Some(v) = v.as_deref().filter(|v| *v != "auto") {
            args.extend([name.into(), v.into()]);
        }
    }
    args
}


/// Opens the native folder picker and keeps the choice; None when cancelled.
#[tauri::command]
pub async fn di_runner_pick_folder<R: Runtime>(app: AppHandle<R>, di_id: String) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    if !is_uuid(&di_id) {
        return Err("The D.I. id must be a UUID.".into());
    }
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog().file().pick_folder(move |folder| {
        let _ = tx.send(folder);
    });
    let Some(folder) = rx.await.map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    let dir = folder.into_path().map_err(|e| e.to_string())?;
    let dir = validate_folder(&dir.to_string_lossy())?;
    let path = folders_path(&app)?;
    let mut folders = read_folders(&path)?;
    let shown = dir.to_string_lossy().into_owned();
    folders.insert(di_id, shown.clone());
    write_folders(&path, &folders)?;
    Ok(Some(shown))
}

#[tauri::command]
pub fn di_runner_folder<R: Runtime>(app: AppHandle<R>, di_id: String) -> Result<Option<String>, String> {
    if !is_uuid(&di_id) {
        return Err("The D.I. id must be a UUID.".into());
    }
    Ok(stored_folder(&folders_path(&app)?, &di_id)?.map(|p| p.to_string_lossy().into_owned()))
}

#[tauri::command]
pub fn di_runner_clear_folder<R: Runtime>(app: AppHandle<R>, di_id: String) -> Result<(), String> {
    if !is_uuid(&di_id) {
        return Err("The D.I. id must be a UUID.".into());
    }
    let path = folders_path(&app)?;
    let mut folders = read_folders(&path)?;
    if folders.remove(&di_id).is_some() {
        write_folders(&path, &folders)?;
    }
    Ok(())
}

/// The D.I.'s seat on this computer ("default" until one is picked).
#[tauri::command]
pub fn di_runner_seat<R: Runtime>(app: AppHandle<R>, di_id: String) -> Result<String, String> {
    if !is_uuid(&di_id) {
        return Err("The D.I. id must be a UUID.".into());
    }
    stored_seat(&seats_path(&app)?, &di_id)
}

#[tauri::command]
pub fn di_runner_set_seat<R: Runtime>(app: AppHandle<R>, di_id: String, seat: String) -> Result<(), String> {
    if !is_uuid(&di_id) || !claude_seats::is_seat_id(&seat) {
        return Err("That isn't a D.I. and seat.".into());
    }
    let path = seats_path(&app)?;
    let mut seats = read_seats(&path)?;
    seats.insert(di_id, seat);
    write_seats(&path, &seats)
}

pub(crate) fn keychain_account(di_id: &str) -> String {
    format!("runner-key:{di_id}")
}

/// Stores the D.I.'s runner key (created through workspace_api_keys_create
/// with p_di_id) in the OS keychain.
#[tauri::command]
pub fn di_runner_set_key(di_id: String, key: String) -> Result<(), String> {
    if !is_uuid(&di_id) {
        return Err("The D.I. id must be a UUID.".into());
    }
    let key = key.trim();
    if key.is_empty() || key.len() > 200 || key.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("That isn't a runner key.".into());
    }
    crate::keychain::set_secret(KEYCHAIN_SERVICE, &keychain_account(&di_id), key).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn di_runner_has_key(di_id: String) -> Result<bool, String> {
    if !is_uuid(&di_id) {
        return Err("The D.I. id must be a UUID.".into());
    }
    crate::keychain::get_secret(KEYCHAIN_SERVICE, &keychain_account(&di_id))
        .map(|v| v.is_some())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn di_runner_forget_key(di_id: String) -> Result<(), String> {
    if !is_uuid(&di_id) {
        return Err("The D.I. id must be a UUID.".into());
    }
    crate::keychain::delete_secret(KEYCHAIN_SERVICE, &keychain_account(&di_id)).map_err(|e| e.to_string())
}

/// A device name: printable, 1–60 characters, else "This computer".
pub fn clean_device(raw: &str) -> String {
    let name: String = raw.trim().chars().filter(|c| !c.is_control()).take(60).collect();
    if name.trim().is_empty() { "This computer".to_string() } else { name.trim().to_string() }
}

/// This computer's name (macOS: its Sharing name), as runs and keys show it.
#[tauri::command]
pub async fn di_runner_device() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(|| {
        #[cfg(target_os = "macos")]
        if let Ok(out) = Command::new("/usr/sbin/scutil").args(["--get", "ComputerName"]).stdin(Stdio::null()).output() {
            if out.status.success() {
                return clean_device(&String::from_utf8_lossy(&out.stdout));
            }
        }
        clean_device(&std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")).unwrap_or_default())
    })
    .await
    .map_err(|e| e.to_string())
}

/// `claude --version`: Claude Code is installed (sign-in shows on the first run).
#[tauri::command]
pub async fn di_runner_check(claude_path: Option<String>) -> Result<String, String> {
    let bin = resolve_claude(claude_path.as_deref())?;
    tauri::async_runtime::spawn_blocking(move || {
        let out = Command::new(bin)
            .arg("--version")
            .stdin(Stdio::null())
            .output()
            .map_err(|_| "Claude Code isn't installed on this computer.".to_string())?;
        if !out.status.success() {
            return Err("Claude Code didn't answer --version.".to_string());
        }
        Ok(String::from_utf8_lossy(&out.stdout).trim().chars().take(100).collect())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Starts (or resumes) the session; lines stream as `di-runner://line`, the end
/// as `di-runner://exit`. The temp MCP config is deleted once `claude` exits.
#[tauri::command]
pub fn di_runner_start<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, DiRunnerState>,
    req: StartRequest,
) -> Result<(), String> {
    validate(&req)?;
    if state.runs.lock().map_err(|e| e.to_string())?.contains_key(&req.run_id) {
        return Err("That run is already running.".into());
    }
    let key = crate::keychain::get_secret_strict(KEYCHAIN_SERVICE, &keychain_account(&req.di_id))
        .map_err(|e| e.to_string())?
        .ok_or("This computer has no runner key for the D.I.")?;
    let mcp_url = mcp_url_for(&crate::config::AppConfig::from_env().supabase_url, cfg!(debug_assertions))?;
    let folder = if req.use_project_folder {
        stored_folder(&folders_path(&app)?, &req.di_id)?
    } else {
        None
    };
    let bin = resolve_claude(req.claude_path.as_deref())?;
    // A missing seat fails here, before anything is written or started.
    let seat = resolve_seat(req.seat.as_deref(), req.agent_name.as_deref(), claude_seats::home().as_deref())?;
    // Path-safe: `new_config_path` names the file here; the run id isn't in it.
    let config_path = new_config_path()?;
    write_private(&config_path, &mcp_config(&mcp_url, &key, &req.wake_id).to_string())
        .map_err(|e| format!("Couldn't write the connector config: {e}"))?;

    // `bin` passed `check_claude_binary`: absolute, canonical, an executable
    // file reached through a path named `claude`.
    let mut cmd = Command::new(bin);
    cmd.args(build_args(&req, &config_path, folder.as_deref()))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(dir) = &folder {
        cmd.current_dir(dir);
    } else {
        cmd.current_dir(std::env::temp_dir());
    }
    apply_seat(&mut cmd, seat.as_deref());
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(_) => {
            // Path-safe: `config_path` is from `new_config_path`.
            let _ = std::fs::remove_file(&config_path);
            return Err("Claude Code isn't installed on this computer.".into());
        }
    };
    let stdout = child.stdout.take().ok_or("No output from Claude Code.")?;
    let stderr = child.stderr.take();
    let child = Arc::new(Mutex::new(child));
    state.runs.lock().map_err(|e| e.to_string())?.insert(
        req.run_id.clone(),
        RunHandle { child: child.clone(), config: config_path.clone() },
    );
    // The last few stderr lines, kept to say why a run failed.
    let tail: Arc<Mutex<VecDeque<String>>> = Arc::default();
    let tail_in = tail.clone();
    let err_reader = std::thread::spawn(move || {
        let Some(err) = stderr else { return };
        for line in BufReader::new(err).lines().map_while(Result::ok) {
            if let Ok(mut t) = tail_in.lock() {
                t.push_back(line.chars().take(200).collect());
                if t.len() > 3 {
                    t.pop_front();
                }
            }
        }
    });

    let run_id = req.run_id.clone();
    let reader_app = app.clone();
    let reader = std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if line.trim().is_empty() {
                continue;
            }
            let _ = reader_app.emit(LINE_EVENT, LinePayload { run_id: run_id.clone(), line });
        }
    });

    let runs = state.runs.clone();
    let run_id = req.run_id.clone();
    let deadline = SystemTime::now() + Duration::from_secs(u64::from(req.timeout_minutes) * 60);
    std::thread::spawn(move || {
        let (code, timed_out) = supervise(&child, deadline);
        let _ = reader.join();
        let _ = err_reader.join();
        // Path-safe: `config_path` is from `new_config_path`.
        let _ = std::fs::remove_file(&config_path);
        let killed = runs.lock().map(|mut m| m.remove(&run_id).is_none()).unwrap_or(false);
        let error = (code != Some(0))
            .then(|| tail.lock().ok().map(|t| t.iter().cloned().collect::<Vec<_>>().join(" ")))
            .flatten()
            .map(|e| e.trim().chars().take(300).collect::<String>())
            .filter(|e| !e.is_empty());
        let _ = app.emit(EXIT_EVENT, ExitPayload { run_id, code, timed_out, killed, error });
    });
    Ok(())
}

/// Kills a running session (a `stop`, a pause or the switch going off).
#[tauri::command]
pub fn di_runner_stop(state: State<'_, DiRunnerState>, run_id: String) -> Result<bool, String> {
    if !is_uuid(&run_id) {
        return Err("The run id must be a UUID.".into());
    }
    let run = state.runs.lock().map_err(|e| e.to_string())?.remove(&run_id);
    match run {
        Some(run) => {
            if let Ok(mut c) = run.child.lock() {
                let _ = c.kill();
            }
            Ok(true)
        }
        None => Ok(false),
    }
}
