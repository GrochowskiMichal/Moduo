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

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::collections::VecDeque;
use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Runtime, State};

pub const LINE_EVENT: &str = "di-runner://line";
pub const EXIT_EVENT: &str = "di-runner://exit";
const KEYCHAIN_SERVICE: &str = "app.moduo.di-runner";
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

fn is_uuid(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 36
        && b.iter().enumerate().all(|(i, c)| match i {
            8 | 13 | 18 | 23 => *c == b'-',
            _ => c.is_ascii_hexdigit(),
        })
}

fn is_session_id(s: &str) -> bool {
    (1..=100).contains(&s.len()) && s.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}

/// Where `claude` is when no path was set: PATH first, then the usual install
/// folders (an app opened from Finder doesn't get the shell's PATH).
pub fn find_claude(path_env: Option<&std::ffi::OsStr>, home: Option<&str>) -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = path_env.map(|p| std::env::split_paths(p).collect()).unwrap_or_default();
    dirs.extend(["/opt/homebrew/bin", "/usr/local/bin"].map(PathBuf::from));
    if let Some(h) = home.filter(|h| Path::new(h).is_absolute()) {
        dirs.extend([".local/bin", ".npm-global/bin", ".bun/bin"].map(|d| Path::new(h).join(d)));
    }
    dirs.into_iter().map(|d| d.join("claude")).find(|p| p.is_absolute() && p.is_file())
}

/// A path the person set for `claude`: absolute, existing, named `claude`.
fn validate_claude_path(p: Option<&str>) -> Result<PathBuf, String> {
    match p.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(find_claude(std::env::var_os("PATH").as_deref(), std::env::var("HOME").ok().as_deref())
            .unwrap_or_else(|| PathBuf::from("claude"))),
        Some(s) => {
            let path = PathBuf::from(s);
            let named = path.file_name().and_then(|n| n.to_str()).map(|n| n == "claude" || n == "claude.exe");
            if !path.is_absolute() || named != Some(true) || !path.is_file() {
                return Err("Claude Code's path must be an absolute path to the claude program.".into());
            }
            Ok(path)
        }
    }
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

/// A project folder the session may read: absolute, existing, and with no
/// character that would break the permission rule it goes into.
pub fn validate_folder(dir: &str) -> Result<PathBuf, String> {
    let p = Path::new(dir);
    let safe = !dir.is_empty()
        && dir.len() <= 1000
        && !dir.chars().any(|c| c.is_whitespace() || c.is_control() || "(),*?[]{}\"\\'".contains(c));
    if !safe {
        return Err("Choose a folder whose path has no spaces, commas, brackets or quotes.".into());
    }
    if !p.is_absolute() || !p.is_dir() || p.parent().is_none() {
        return Err("The project folder must be an existing folder (not the whole disk).".into());
    }
    Ok(p.to_path_buf())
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
    args
}

fn write_private(path: &Path, contents: &str) -> std::io::Result<()> {
    let mut opts = std::fs::OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut f = opts.open(path)?;
    f.write_all(contents.as_bytes())
}

/// The project folder per D.I., picked natively and kept on this computer.
fn folders_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    use tauri::Manager;
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("moduo");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("di-runner.json"))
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

fn keychain_account(di_id: &str) -> String {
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
    let bin = validate_claude_path(claude_path.as_deref())?;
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
    let config_path = std::env::temp_dir().join(format!("moduo-di-{}.json", req.run_id));
    let _ = std::fs::remove_file(&config_path);
    write_private(&config_path, &mcp_config(&mcp_url, &key, &req.wake_id).to_string())
        .map_err(|e| format!("Couldn't write the connector config: {e}"))?;

    let bin = validate_claude_path(req.claude_path.as_deref())?;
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
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(_) => {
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

/// The D.I.'s runner key from the keychain (ANW-17 Take over uses it too).
pub fn runner_key(di_id: &str) -> Result<String, String> {
    crate::keychain::get_secret_strict(KEYCHAIN_SERVICE, &keychain_account(di_id))
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "This computer has no runner key for the D.I.".to_string())
}

/// The project folder picked for the D.I. on this computer (ANW-17).
pub fn di_folder<R: Runtime>(app: &AppHandle<R>, di_id: &str) -> Result<Option<PathBuf>, String> {
    stored_folder(&folders_path(app)?, di_id)
}

/// A private temp file for a connector config (ANW-17).
pub fn write_private_config(path: &Path, contents: &str) -> std::io::Result<()> {
    write_private(path, contents)
}

/// The validated `claude` binary (ANW-17).
pub fn claude_bin(p: Option<&str>) -> Result<PathBuf, String> {
    validate_claude_path(p)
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

#[cfg(test)]
mod tests {
    use super::*;

    const RUN: &str = "11111111-2222-4333-8444-555555555555";
    const DI: &str = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    const WAKE: &str = "99999999-8888-4777-8666-555555555555";

    fn req() -> StartRequest {
        StartRequest {
            run_id: RUN.into(),
            di_id: DI.into(),
            wake_id: WAKE.into(),
            prompt: "You are D.I. Maciej.".into(),
            resume_session_id: None,
            use_project_folder: false,
            timeout_minutes: 20,
            claude_path: None,
        }
    }

    fn flag<'a>(args: &'a [String], name: &str) -> Option<&'a str> {
        args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).map(String::as_str)
    }

    /// A real folder with a path the permission rule can hold.
    fn safe_dir() -> PathBuf {
        let d = std::env::temp_dir().join(format!("moduo-di-proj-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        d.canonicalize().unwrap()
    }

    #[test]
    fn command_line_is_headless_stream_json_with_only_moduo() {
        let args = build_args(&req(), Path::new("/tmp/moduo-di-x.json"), None);
        assert_eq!(flag(&args, "-p"), Some("You are D.I. Maciej."));
        assert_eq!(flag(&args, "--output-format"), Some("stream-json"));
        assert!(args.contains(&"--verbose".to_string()));
        assert_eq!(flag(&args, "--mcp-config"), Some("/tmp/moduo-di-x.json"));
        assert!(args.contains(&"--strict-mcp-config".to_string()));
        assert_eq!(flag(&args, "--permission-mode"), Some("dontAsk"), "nothing unapproved runs");
        assert_eq!(flag(&args, "--allowedTools"), Some("mcp__moduo__*"));
        assert_eq!(flag(&args, "--tools"), Some(""), "no built-in tools without a project folder");
        assert!(!args.contains(&"--add-dir".to_string()));
        assert!(!args.contains(&"--resume".to_string()));
        assert!(!args.iter().any(|a| a.contains("dangerously") || a == "bypassPermissions"));
    }

    #[test]
    fn follow_up_resumes_and_project_folder_reads_only_inside_it() {
        let dir = safe_dir();
        let mut r = req();
        r.resume_session_id = Some("0b6f7a2e-1111-4222-8333-944455556666".into());
        let args = build_args(&r, Path::new("/tmp/c.json"), Some(&dir));
        let d = dir.to_string_lossy();
        assert_eq!(flag(&args, "--resume"), Some("0b6f7a2e-1111-4222-8333-944455556666"));
        assert_eq!(flag(&args, "--add-dir"), Some(d.as_ref()));
        assert_eq!(flag(&args, "--tools"), Some("Read,Glob,Grep"));
        let allowed = flag(&args, "--allowedTools").unwrap();
        assert_eq!(allowed, format!("mcp__moduo__*,Read(/{d}/**)"));
        // No unscoped read tool is allowed: each entry is Moduo's or scoped to the folder.
        for entry in allowed.split(',') {
            assert!(entry.starts_with("mcp__moduo__") || entry.ends_with(&format!("{d}/**)")), "{entry}");
        }
        assert_eq!(flag(&args, "--permission-mode"), Some("dontAsk"));
    }

    #[test]
    fn project_folder_only_when_picked_and_valid() {
        let dir = safe_dir();
        let store = dir.join("di-runner.json");
        let _ = std::fs::remove_file(&store);
        assert_eq!(stored_folder(&store, DI), Ok(None), "nothing picked");
        let mut m = HashMap::new();
        m.insert(DI.to_string(), dir.to_string_lossy().into_owned());
        m.insert("other".to_string(), "relative/dir".to_string());
        write_folders(&store, &m).unwrap();
        assert_eq!(stored_folder(&store, DI), Ok(Some(dir.clone())));
        assert_eq!(stored_folder(&store, "other"), Ok(None), "an invalid stored folder is ignored");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&store).unwrap().permissions().mode() & 0o777, 0o600);
        }
        for bad in ["relative/dir", "/", "/no/such/folder/moduo", "/tmp/a b", "/tmp/a,b", "/tmp/a)", "/tmp/a*"] {
            assert!(validate_folder(bad).is_err(), "{bad} should be refused");
        }
        std::fs::write(&store, "not json").unwrap();
        assert!(stored_folder(&store, DI).is_err(), "a corrupt store is an error, not \"none\"");
        std::fs::remove_file(&store).unwrap();
    }

    #[test]
    fn connector_address_is_the_builds_never_the_webviews() {
        let prod = "https://wtoonrvuqumihpkbvwvs.supabase.co";
        assert_eq!(mcp_url_for(prod, false).unwrap(), "https://mcp.moduo.app");
        assert_eq!(mcp_url_for(&format!("{prod}/"), true).unwrap(), "https://mcp.moduo.app");
        assert_eq!(
            mcp_url_for("https://abc.supabase.co", false).unwrap(),
            "https://abc.supabase.co/functions/v1/moduo-mcp"
        );
        // The local stack only in a debug build.
        assert_eq!(
            mcp_url_for("http://127.0.0.1:54321", true).unwrap(),
            "http://127.0.0.1:54321/functions/v1/moduo-mcp"
        );
        assert!(mcp_url_for("http://127.0.0.1:54321", false).is_err());
        assert!(mcp_url_for("http://localhost:54321", false).is_err());
        for bad in [
            "https://evil.example.com",
            "http://abc.supabase.co",
            "https://abc.supabase.co.evil.com",
            "https://user:pw@abc.supabase.co",
            "https://abc.supabase.co/x",
            "file:///etc/passwd",
            "not a url",
        ] {
            assert!(mcp_url_for(bad, true).is_err(), "{bad} should be refused");
        }
        // The start request carries no address at all.
        let src = include_str!("di_runner.rs");
        let code = src.split("#[cfg(test)]").next().unwrap();
        let start = code.split("pub struct StartRequest").nth(1).unwrap().split('}').next().unwrap();
        assert!(!start.contains("url") && !start.contains("dir"), "{start}");
    }

    #[test]
    fn claude_is_found_on_path_or_in_the_usual_folders() {
        let dir = safe_dir().join("bin");
        std::fs::create_dir_all(&dir).unwrap();
        let bin = dir.join("claude");
        std::fs::write(&bin, "").unwrap();
        assert_eq!(find_claude(Some(dir.as_os_str()), None), Some(bin.clone()));
        let home = safe_dir().join("home");
        std::fs::create_dir_all(home.join(".local/bin")).unwrap();
        std::fs::write(home.join(".local/bin/claude"), "").unwrap();
        let found = find_claude(Some(std::ffi::OsStr::new("/nonexistent")), home.to_str());
        // A machine with Homebrew's claude finds that first; otherwise the home install.
        assert!(found.is_some());
        assert!(find_claude(None, Some("relative")).is_none_or(|p| p.is_absolute()));
    }

    #[test]
    fn device_names_are_printable_and_bounded() {
        assert_eq!(clean_device(" Mike's MacBook\n"), "Mike's MacBook");
        assert_eq!(clean_device("\u{7}"), "This computer");
        assert_eq!(clean_device(&"x".repeat(100)).len(), 60);
    }

    #[test]
    fn mcp_config_holds_only_moduo_with_the_key_and_wake() {
        let c = mcp_config("https://mcp.moduo.app", "mk_live_x", WAKE);
        let servers = c["mcpServers"].as_object().unwrap();
        assert_eq!(servers.len(), 1);
        assert_eq!(c["mcpServers"]["moduo"]["headers"]["Authorization"], "Bearer mk_live_x");
        assert_eq!(c["mcpServers"]["moduo"]["headers"]["x-moduo-wake-id"], WAKE);
    }

    #[test]
    fn validates_every_input() {
        assert!(validate(&req()).is_ok());
        type Case = Box<dyn Fn(&mut StartRequest)>;
        let cases: Vec<Case> = vec![
            Box::new(|r| r.run_id = "../etc".into()),
            Box::new(|r| r.di_id = "x".into()),
            Box::new(|r| r.wake_id = String::new()),
            Box::new(|r| r.prompt = "  ".into()),
            Box::new(|r| r.prompt = "x".repeat(MAX_PROMPT + 1)),
            Box::new(|r| r.resume_session_id = Some("a b; rm".into())),
            Box::new(|r| r.timeout_minutes = 0),
            Box::new(|r| r.timeout_minutes = 121),
            Box::new(|r| r.claude_path = Some("/bin/sh".into())),
            Box::new(|r| r.claude_path = Some("claude".into())),
        ];
        for (i, f) in cases.iter().enumerate() {
            let mut r = req();
            f(&mut r);
            assert!(validate(&r).is_err(), "case {i} should be refused");
        }
    }

    #[test]
    fn timeout_defaults_to_twenty_minutes_and_is_bounded() {
        let mut r = req();
        r.timeout_minutes = 20;
        assert!(validate(&r).is_ok());
        r.timeout_minutes = MAX_TIMEOUT_MINUTES;
        assert!(validate(&r).is_ok());
    }

    #[cfg(unix)]
    #[test]
    fn timeout_kills_the_process_at_the_deadline() {
        let slow = Command::new("/bin/sleep").arg("30").spawn().unwrap();
        let slow = Arc::new(Mutex::new(slow));
        let started = std::time::Instant::now();
        let (code, timed_out) = supervise(&slow, SystemTime::now() + Duration::from_millis(300));
        assert!(timed_out && code.is_none());
        assert!(started.elapsed() < Duration::from_secs(5), "killed at the deadline");
        assert!(slow.lock().unwrap().try_wait().unwrap().is_some(), "the process is gone");

        let quick = Arc::new(Mutex::new(Command::new("/usr/bin/true").spawn().unwrap()));
        assert_eq!(supervise(&quick, SystemTime::now() + Duration::from_secs(30)), (Some(0), false));
    }

    #[test]
    fn no_auth_reads_the_runner_never_names_claudes_login() {
        // The command line and config carry nothing of the Claude login, and
        // this module names no path under ~/.claude nor any credential file.
        let args = build_args(&req(), Path::new("/tmp/c.json"), None);
        assert!(!args.iter().any(|a| a.contains(".claude") || a.contains("credentials")));
        let src = include_str!("di_runner.rs");
        let code = src.split("#[cfg(test)]").next().unwrap();
        for needle in ["\".claude", "/.claude", "credentials.json", "ANTHROPIC_API_KEY", "api.anthropic.com", "home_dir"] {
            assert!(!code.contains(needle), "the runner must not touch {needle}");
        }
    }

    #[test]
    fn temp_config_is_private_to_the_user() {
        let path = std::env::temp_dir().join(format!("moduo-di-test-{}.json", std::process::id()));
        let _ = std::fs::remove_file(&path);
        write_private(&path, "{}").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
        }
        std::fs::remove_file(&path).unwrap();
    }
}
