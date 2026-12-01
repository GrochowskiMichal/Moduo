//! ANW-16 (specs/anw-v1.md decisions 22–23; AC23, AC24): the desktop runner's
//! Rust half. It launches the person's own `claude` headless, streams its
//! stream-json lines back as Tauri events and kills it on stop or timeout.
//!
//! What it never does: read Claude Code's own config folder or login, call a
//! Claude endpoint, or pass the session any tool but Moduo's connector (plus
//! read tools in a project folder the person chose). The runner key (a
//! D.I.-bound Moduo API key) lives in the OS keychain and reaches `claude`
//! only through a temp MCP config readable by this user, deleted after the run.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Runtime, State};

pub const LINE_EVENT: &str = "di-runner://line";
pub const EXIT_EVENT: &str = "di-runner://exit";
const KEYCHAIN_SERVICE: &str = "app.moduo.di-runner";
const MAX_PROMPT: usize = 20_000;
const MAX_TIMEOUT_MINUTES: u32 = 120;
const MIN_TIMEOUT_MINUTES: u32 = 1;

/// Live runs by run id.
#[derive(Default)]
pub struct DiRunnerState {
    runs: Arc<Mutex<HashMap<String, Arc<Mutex<Child>>>>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartRequest {
    pub run_id: String,
    pub di_id: String,
    pub wake_id: String,
    pub prompt: String,
    pub resume_session_id: Option<String>,
    pub project_dir: Option<String>,
    pub timeout_minutes: u32,
    pub claude_path: Option<String>,
    pub mcp_url: String,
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

/// A path the person set for `claude`: absolute, existing, named `claude`.
fn validate_claude_path(p: Option<&str>) -> Result<PathBuf, String> {
    match p.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(PathBuf::from("claude")),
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

fn validate_mcp_url(url: &str) -> Result<(), String> {
    let ok = url.len() <= 300
        && (url.starts_with("https://") || url.starts_with("http://127.0.0.1:") || url.starts_with("http://localhost:"))
        && !url.chars().any(|c| c.is_whitespace() || c.is_control());
    if ok { Ok(()) } else { Err("The connector address isn't valid.".into()) }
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
    if let Some(dir) = &req.project_dir {
        let p = Path::new(dir);
        if !p.is_absolute() || !p.is_dir() {
            return Err("The project folder must be an existing absolute folder.".into());
        }
    }
    validate_claude_path(req.claude_path.as_deref())?;
    validate_mcp_url(&req.mcp_url)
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

/// The `claude` arguments (flags confirmed against `claude --help`, v2.x):
/// headless, stream-json, only the Moduo connector, no built-in tools but
/// read tools in a chosen project folder.
pub fn build_args(req: &StartRequest, mcp_config_path: &Path) -> Vec<String> {
    let mut args: Vec<String> = vec![
        "-p".into(),
        req.prompt.clone(),
        "--output-format".into(),
        "stream-json".into(),
        "--verbose".into(),
        "--mcp-config".into(),
        mcp_config_path.to_string_lossy().into_owned(),
        "--strict-mcp-config".into(),
    ];
    match &req.project_dir {
        Some(dir) => {
            args.extend(["--tools".into(), "Read,Glob,Grep".into()]);
            args.extend(["--allowedTools".into(), "mcp__moduo__*,Read,Glob,Grep".into()]);
            args.extend(["--add-dir".into(), dir.clone()]);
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
    let config_path = std::env::temp_dir().join(format!("moduo-di-{}.json", req.run_id));
    let _ = std::fs::remove_file(&config_path);
    write_private(&config_path, &mcp_config(&req.mcp_url, &key, &req.wake_id).to_string())
        .map_err(|e| format!("Couldn't write the connector config: {e}"))?;

    let bin = validate_claude_path(req.claude_path.as_deref())?;
    let mut cmd = Command::new(bin);
    cmd.args(build_args(&req, &config_path))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    if let Some(dir) = &req.project_dir {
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
    let child = Arc::new(Mutex::new(child));
    state.runs.lock().map_err(|e| e.to_string())?.insert(req.run_id.clone(), child.clone());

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
    let deadline = Instant::now() + Duration::from_secs(u64::from(req.timeout_minutes) * 60);
    std::thread::spawn(move || {
        let mut timed_out = false;
        let code = loop {
            let status = child.lock().ok().and_then(|mut c| c.try_wait().ok().flatten());
            if let Some(s) = status {
                break s.code();
            }
            if Instant::now() >= deadline {
                timed_out = true;
                if let Ok(mut c) = child.lock() {
                    let _ = c.kill();
                    let _ = c.wait();
                }
                break None;
            }
            std::thread::sleep(Duration::from_millis(250));
        };
        let _ = reader.join();
        let _ = std::fs::remove_file(&config_path);
        let killed = runs.lock().map(|mut m| m.remove(&run_id).is_none()).unwrap_or(false);
        let _ = app.emit(EXIT_EVENT, ExitPayload { run_id, code, timed_out, killed });
    });
    Ok(())
}

/// Kills a running session (a `stop`, a pause or the switch going off).
#[tauri::command]
pub fn di_runner_stop(state: State<'_, DiRunnerState>, run_id: String) -> Result<bool, String> {
    if !is_uuid(&run_id) {
        return Err("The run id must be a UUID.".into());
    }
    let child = state.runs.lock().map_err(|e| e.to_string())?.remove(&run_id);
    match child {
        Some(c) => {
            if let Ok(mut c) = c.lock() {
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
            project_dir: None,
            timeout_minutes: 20,
            claude_path: None,
            mcp_url: "https://mcp.moduo.app".into(),
        }
    }

    fn flag<'a>(args: &'a [String], name: &str) -> Option<&'a str> {
        args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).map(String::as_str)
    }

    #[test]
    fn command_line_is_headless_stream_json_with_only_moduo() {
        let args = build_args(&req(), Path::new("/tmp/moduo-di-x.json"));
        assert_eq!(flag(&args, "-p"), Some("You are D.I. Maciej."));
        assert_eq!(flag(&args, "--output-format"), Some("stream-json"));
        assert!(args.contains(&"--verbose".to_string()));
        assert_eq!(flag(&args, "--mcp-config"), Some("/tmp/moduo-di-x.json"));
        assert!(args.contains(&"--strict-mcp-config".to_string()));
        assert_eq!(flag(&args, "--allowedTools"), Some("mcp__moduo__*"));
        assert_eq!(flag(&args, "--tools"), Some(""), "no built-in tools without a project folder");
        assert!(!args.contains(&"--add-dir".to_string()));
        assert!(!args.contains(&"--resume".to_string()));
        assert!(!args.iter().any(|a| a.contains("dangerously")));
    }

    #[test]
    fn follow_up_resumes_and_project_folder_adds_read_tools() {
        let dir = std::env::temp_dir();
        let mut r = req();
        r.resume_session_id = Some("0b6f7a2e-1111-4222-8333-944455556666".into());
        r.project_dir = Some(dir.to_string_lossy().into_owned());
        let args = build_args(&r, Path::new("/tmp/c.json"));
        assert_eq!(flag(&args, "--resume"), Some("0b6f7a2e-1111-4222-8333-944455556666"));
        assert_eq!(flag(&args, "--add-dir"), Some(dir.to_string_lossy().as_ref()));
        assert_eq!(flag(&args, "--tools"), Some("Read,Glob,Grep"));
        assert_eq!(flag(&args, "--allowedTools"), Some("mcp__moduo__*,Read,Glob,Grep"));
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
        let cases: Vec<Box<dyn Fn(&mut StartRequest)>> = vec![
            Box::new(|r| r.run_id = "../etc".into()),
            Box::new(|r| r.di_id = "x".into()),
            Box::new(|r| r.wake_id = String::new()),
            Box::new(|r| r.prompt = "  ".into()),
            Box::new(|r| r.prompt = "x".repeat(MAX_PROMPT + 1)),
            Box::new(|r| r.resume_session_id = Some("a b; rm".into())),
            Box::new(|r| r.timeout_minutes = 0),
            Box::new(|r| r.timeout_minutes = 121),
            Box::new(|r| r.project_dir = Some("relative/dir".into())),
            Box::new(|r| r.project_dir = Some("/no/such/folder/moduo".into())),
            Box::new(|r| r.claude_path = Some("/bin/sh".into())),
            Box::new(|r| r.claude_path = Some("claude".into())),
            Box::new(|r| r.mcp_url = "file:///etc/passwd".into()),
            Box::new(|r| r.mcp_url = "https://x y".into()),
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

    #[test]
    fn no_auth_reads_the_runner_never_names_claudes_login() {
        // The command line and config carry nothing of the Claude login, and
        // this module names no path under ~/.claude nor any credential file.
        let args = build_args(&req(), Path::new("/tmp/c.json"));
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
