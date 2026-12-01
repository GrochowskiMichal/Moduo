//! ANW-17 (specs/anw-v1.md decision 25): Take over. Runs `claude --resume <id>`
//! interactively in a pseudo-terminal, with the same Moduo connector, key and
//! project-folder rule the headless run had, and streams its bytes to the
//! webview's terminal panel. The panel closing kills the process.
//!
//! The pty is opened with `libc::openpty` (Unix only): the spec names
//! `portable-pty`, which this build can't fetch; the surface is the same.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Runtime, State};

pub const DATA_EVENT: &str = "di-terminal://data";
pub const EXIT_EVENT: &str = "di-terminal://exit";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalRequest {
    pub run_id: String,
    pub di_id: String,
    pub wake_id: String,
    pub session_id: String,
    pub use_project_folder: bool,
    pub claude_path: Option<String>,
    pub cols: u16,
    pub rows: u16,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DataPayload {
    run_id: String,
    /// The pty's bytes, base64 (a chunk may split a UTF-8 character).
    data: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ExitPayload {
    run_id: String,
    code: Option<i32>,
}

#[cfg(unix)]
struct Term {
    master: std::fs::File,
    child: std::process::Child,
    config: std::path::PathBuf,
}

#[derive(Default)]
pub struct DiTerminalState {
    #[cfg(unix)]
    terms: Arc<Mutex<HashMap<String, Term>>>,
    #[cfg(not(unix))]
    #[allow(dead_code)]
    terms: Arc<Mutex<HashMap<String, ()>>>,
}

impl DiTerminalState {
    /// The app quitting kills every taken-over session.
    pub fn kill_all(&self) {
        #[cfg(unix)]
        if let Ok(mut m) = self.terms.lock() {
            for (_, mut t) in m.drain() {
                let _ = t.child.kill();
                let _ = std::fs::remove_file(&t.config);
            }
        }
    }
}

fn clamp_size(cols: u16, rows: u16) -> (u16, u16) {
    (cols.clamp(20, 500), rows.clamp(5, 200))
}

/// The interactive arguments: resume the session with only the Moduo connector
/// and the same tool limits as the headless run, but no `-p` and no
/// `dontAsk`: the person at the keyboard answers the prompts.
pub fn take_over_args(
    session_id: &str,
    mcp_config_path: &std::path::Path,
    folder: Option<&std::path::Path>,
) -> Vec<String> {
    let mut args: Vec<String> = vec![
        "--resume".into(),
        session_id.into(),
        "--mcp-config".into(),
        mcp_config_path.to_string_lossy().into_owned(),
        "--strict-mcp-config".into(),
    ];
    match folder {
        Some(dir) => {
            let dir = dir.to_string_lossy();
            let dir = dir.trim_end_matches('/');
            args.extend(["--tools".into(), "Read,Glob,Grep".into()]);
            args.extend([
                "--allowedTools".into(),
                format!("mcp__moduo__*,Read(/{dir}/**)"),
            ]);
            args.extend(["--add-dir".into(), dir.to_string()]);
        }
        None => {
            args.extend(["--tools".into(), String::new()]);
            args.extend(["--allowedTools".into(), "mcp__moduo__*".into()]);
        }
    }
    args
}

pub fn validate(req: &TerminalRequest) -> Result<(), String> {
    let uuid = |s: &str| s.len() == 36 && s.chars().all(|c| c.is_ascii_hexdigit() || c == '-');
    if !uuid(&req.run_id) || !uuid(&req.di_id) || !uuid(&req.wake_id) {
        return Err("The run, D.I. and wake ids must be UUIDs.".into());
    }
    let ok = !req.session_id.is_empty()
        && req.session_id.len() <= 100
        && req
            .session_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if !ok {
        return Err("That isn't a session id.".into());
    }
    Ok(())
}

#[cfg(unix)]
fn set_size(fd: std::os::fd::RawFd, cols: u16, rows: u16) {
    let ws = libc::winsize {
        ws_row: rows,
        ws_col: cols,
        ws_xpixel: 0,
        ws_ypixel: 0,
    };
    // SAFETY: TIOCSWINSZ reads a winsize from a valid pointer on an open fd.
    unsafe {
        libc::ioctl(fd, libc::TIOCSWINSZ, &ws);
    }
}

/// Starts `claude --resume` in a pty for a run taken over on this computer.
#[cfg(unix)]
#[tauri::command]
pub fn di_terminal_open<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, DiTerminalState>,
    req: TerminalRequest,
) -> Result<(), String> {
    use base64::Engine;
    use std::io::Read;
    use std::os::fd::{AsRawFd, FromRawFd};
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};

    use super::di_runner;

    validate(&req)?;
    if state
        .terms
        .lock()
        .map_err(|e| e.to_string())?
        .contains_key(&req.run_id)
    {
        return Err("That session is already open.".into());
    }
    let key = crate::keychain::get_secret_strict(
        di_runner::KEYCHAIN_SERVICE,
        &di_runner::keychain_account(&req.di_id),
    )
    .map_err(|e| e.to_string())?
    .ok_or_else(|| "This computer has no runner key for the D.I.".to_string())?;
    let mcp_url = di_runner::mcp_url_for(
        &crate::config::AppConfig::from_env().supabase_url,
        cfg!(debug_assertions),
    )?;
    let folder = if req.use_project_folder {
        di_runner::stored_folder(&di_runner::folders_path(&app)?, &req.di_id)?
    } else {
        None
    };
    let config = std::env::temp_dir().join(format!("moduo-di-term-{}.json", req.run_id));
    let _ = std::fs::remove_file(&config);
    di_runner::write_private(
        &config,
        &di_runner::mcp_config(&mcp_url, &key, &req.wake_id).to_string(),
    )
    .map_err(|e| format!("Couldn't write the connector config: {e}"))?;

    let (cols, rows) = clamp_size(req.cols, req.rows);
    let mut master_fd: libc::c_int = -1;
    let mut slave_fd: libc::c_int = -1;
    let mut ws = libc::winsize {
        ws_row: rows,
        ws_col: cols,
        ws_xpixel: 0,
        ws_ypixel: 0,
    };
    // SAFETY: openpty writes two fds into valid pointers; the winsize is read only.
    let rc = unsafe {
        libc::openpty(
            &mut master_fd,
            &mut slave_fd,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            &mut ws,
        )
    };
    if rc != 0 {
        let _ = std::fs::remove_file(&config);
        return Err("Couldn't open a terminal.".into());
    }
    // SAFETY: openpty returned these fds and nothing else owns them.
    let master = unsafe { std::fs::File::from_raw_fd(master_fd) };
    let slave = unsafe { std::fs::File::from_raw_fd(slave_fd) };

    let bin = di_runner::validate_claude_path(req.claude_path.as_deref())?;
    let mut cmd = Command::new(bin);
    cmd.args(take_over_args(&req.session_id, &config, folder.as_deref()))
        .env("TERM", "xterm-256color")
        .stdin(Stdio::from(slave.try_clone().map_err(|e| e.to_string())?))
        .stdout(Stdio::from(slave.try_clone().map_err(|e| e.to_string())?))
        .stderr(Stdio::from(slave));
    cmd.current_dir(folder.clone().unwrap_or_else(std::env::temp_dir));
    // SAFETY: only async-signal-safe calls between fork and exec.
    unsafe {
        cmd.pre_exec(|| {
            if libc::setsid() == -1 {
                return Err(std::io::Error::last_os_error());
            }
            libc::ioctl(0, libc::TIOCSCTTY as _, 0);
            Ok(())
        });
    }
    let child = match cmd.spawn() {
        Ok(c) => c,
        Err(_) => {
            let _ = std::fs::remove_file(&config);
            return Err("Claude Code isn't installed on this computer.".into());
        }
    };
    drop(cmd);

    let mut reader = master.try_clone().map_err(|e| e.to_string())?;
    let master_raw = master.as_raw_fd();
    state.terms.lock().map_err(|e| e.to_string())?.insert(
        req.run_id.clone(),
        Term {
            master,
            child,
            config: config.clone(),
        },
    );
    let _ = master_raw;

    let terms = state.terms.clone();
    let run_id = req.run_id.clone();
    std::thread::spawn(move || {
        let mut buf = [0u8; 8192];
        loop {
            match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let data = base64::engine::general_purpose::STANDARD.encode(&buf[..n]);
                    let _ = app.emit(
                        DATA_EVENT,
                        DataPayload {
                            run_id: run_id.clone(),
                            data,
                        },
                    );
                }
            }
        }
        // EOF: the process ended (or the panel closed and killed it).
        let ended = terms.lock().ok().and_then(|mut m| m.remove(&run_id));
        let code = ended.and_then(|mut t| {
            let _ = std::fs::remove_file(&t.config);
            t.child.wait().ok().and_then(|s| s.code())
        });
        let _ = std::fs::remove_file(&config);
        let _ = app.emit(EXIT_EVENT, ExitPayload { run_id, code });
    });
    Ok(())
}

#[cfg(not(unix))]
#[tauri::command]
pub fn di_terminal_open<R: Runtime>(
    _app: AppHandle<R>,
    _state: State<'_, DiTerminalState>,
    _req: TerminalRequest,
) -> Result<(), String> {
    Err("Take over needs macOS or Linux.".into())
}

/// Keys typed in the panel.
#[tauri::command]
pub fn di_terminal_write(
    state: State<'_, DiTerminalState>,
    run_id: String,
    data: String,
) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::io::Write;
        let mut m = state.terms.lock().map_err(|e| e.to_string())?;
        let t = m.get_mut(&run_id).ok_or("That session isn't open.")?;
        t.master
            .write_all(data.as_bytes())
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(not(unix))]
    {
        let _ = (state, run_id, data);
        Err("Take over needs macOS or Linux.".into())
    }
}

#[tauri::command]
pub fn di_terminal_resize(
    state: State<'_, DiTerminalState>,
    run_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::os::fd::AsRawFd;
        let m = state.terms.lock().map_err(|e| e.to_string())?;
        let t = m.get(&run_id).ok_or("That session isn't open.")?;
        let (cols, rows) = clamp_size(cols, rows);
        set_size(t.master.as_raw_fd(), cols, rows);
        Ok(())
    }
    #[cfg(not(unix))]
    {
        let _ = (state, run_id, cols, rows);
        Err("Take over needs macOS or Linux.".into())
    }
}

/// The panel closed: kill the session.
#[tauri::command]
pub fn di_terminal_close(
    state: State<'_, DiTerminalState>,
    run_id: String,
) -> Result<bool, String> {
    #[cfg(unix)]
    {
        let t = state
            .terms
            .lock()
            .map_err(|e| e.to_string())?
            .remove(&run_id);
        Ok(match t {
            Some(mut t) => {
                let _ = t.child.kill();
                let _ = t.child.wait();
                let _ = std::fs::remove_file(&t.config);
                true
            }
            None => false,
        })
    }
    #[cfg(not(unix))]
    {
        let _ = (state, run_id);
        Ok(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn req() -> TerminalRequest {
        TerminalRequest {
            run_id: "11111111-2222-4333-8444-555555555555".into(),
            di_id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee".into(),
            wake_id: "99999999-8888-4777-8666-555555555555".into(),
            session_id: "0b6f7a2e-1111-4222-8333-944455556666".into(),
            use_project_folder: false,
            claude_path: None,
            cols: 80,
            rows: 24,
        }
    }

    #[test]
    fn take_over_resumes_interactively_with_only_moduo() {
        let args = take_over_args("sess-1", std::path::Path::new("/tmp/c.json"), None);
        assert_eq!(&args[..2], ["--resume", "sess-1"]);
        assert!(args.contains(&"--strict-mcp-config".to_string()));
        assert!(!args.contains(&"-p".to_string()));
        assert!(!args.contains(&"dontAsk".to_string()));
        let at = args.iter().position(|a| a == "--allowedTools").unwrap();
        assert_eq!(args[at + 1], "mcp__moduo__*");
    }

    #[test]
    fn folder_reads_stay_inside_it() {
        let args = take_over_args(
            "s",
            std::path::Path::new("/tmp/c.json"),
            Some(std::path::Path::new("/Users/x/p/")),
        );
        let at = args.iter().position(|a| a == "--allowedTools").unwrap();
        assert_eq!(args[at + 1], "mcp__moduo__*,Read(//Users/x/p/**)");
    }

    #[test]
    fn validates_ids_and_clamps_size() {
        assert!(validate(&req()).is_ok());
        let mut r = req();
        r.session_id = "x; rm -rf /".into();
        assert!(validate(&r).is_err());
        let mut r = req();
        r.run_id = "nope".into();
        assert!(validate(&r).is_err());
        assert_eq!(clamp_size(0, 9999), (20, 200));
    }

    #[cfg(unix)]
    #[test]
    fn a_pty_round_trips_bytes() {
        use std::io::{Read, Write};
        use std::os::fd::FromRawFd;
        let (mut m, mut s) = (-1, -1);
        let rc = unsafe {
            libc::openpty(
                &mut m,
                &mut s,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            )
        };
        assert_eq!(rc, 0);
        let mut master = unsafe { std::fs::File::from_raw_fd(m) };
        let mut slave = unsafe { std::fs::File::from_raw_fd(s) };
        master.write_all(b"hi\n").unwrap();
        let mut buf = [0u8; 16];
        let n = slave.read(&mut buf).unwrap();
        assert_eq!(&buf[..n], b"hi\n");
    }
}
