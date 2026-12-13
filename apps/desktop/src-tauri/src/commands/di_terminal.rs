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
    /// The run's seat id, never a path.
    #[serde(default)]
    pub seat: Option<String>,
    #[serde(default)]
    pub agent_name: Option<String>,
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

#[cfg(unix)]
impl Term {
    /// Kills the session's whole process group (it leads one: `setsid`), so
    /// nothing it started keeps the terminal open, and removes its config.
    fn kill(&mut self) {
        if let Ok(pid) = libc::pid_t::try_from(self.child.id()) {
            // SAFETY: signals the process group this session leads.
            unsafe {
                libc::killpg(pid, libc::SIGKILL);
            }
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
        // Path-safe: `config` is from `di_runner::new_config_path`.
        let _ = std::fs::remove_file(&self.config);
    }
}

impl DiTerminalState {
    /// The app quitting, or the webview starting again, kills every
    /// taken-over session. Returns how many there were.
    pub fn kill_all(&self) -> usize {
        #[cfg(unix)]
        if let Ok(mut m) = self.terms.lock() {
            let n = m.len();
            for (_, mut t) in m.drain() {
                t.kill();
            }
            return n;
        }
        0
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
    use super::di_runner::is_uuid;
    if !is_uuid(&req.run_id) || !is_uuid(&req.di_id) || !is_uuid(&req.wake_id) {
        return Err("The run, D.I. and wake ids must be UUIDs.".into());
    }
    if !super::di_runner::is_session_id(&req.session_id) {
        return Err("That isn't a session id.".into());
    }
    super::di_runner::validate_seat(req.seat.as_deref(), req.agent_name.as_deref())?;
    super::di_runner::validate_claude_path(req.claude_path.as_deref()).map(|_| ())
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
    // Absolute, canonical, an executable file reached through a path named
    // `claude` (`check_claude_binary`); never a webview path unchecked.
    let bin = di_runner::resolve_claude(req.claude_path.as_deref())?;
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
    // The run's seat; a missing one fails before anything is written.
    let seat = di_runner::resolve_seat(
        req.seat.as_deref(),
        req.agent_name.as_deref(),
        super::claude_seats::home().as_deref(),
    )?;
    // Path-safe: `new_config_path` names the file in the app's temp folder;
    // the run id isn't in it.
    let config = di_runner::new_config_path()?;
    di_runner::write_private(
        &config,
        &di_runner::mcp_config(&mcp_url, &key, &req.wake_id).to_string(),
    )
    .map_err(|e| format!("Couldn't write the connector config: {e}"))?;
    // From here every failure removes the config (it holds the runner key).
    let started = spawn_in_pty(&bin, &req, &config, folder, seat.as_deref());
    let (master, child) = match started {
        Ok(s) => s,
        Err(e) => {
            // Path-safe: `config` is from `new_config_path`.
            let _ = std::fs::remove_file(&config);
            return Err(e);
        }
    };
    let mut reader = match master.try_clone() {
        Ok(r) => r,
        Err(e) => {
            let mut t = Term {
                master,
                child,
                config,
            };
            t.kill();
            return Err(e.to_string());
        }
    };
    {
        let mut terms = state.terms.lock().map_err(|e| e.to_string())?;
        terms.insert(
            req.run_id.clone(),
            Term {
                master,
                child,
                config: config.clone(),
            },
        );
    }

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
            // Path-safe: both configs are from `di_runner::new_config_path`.
            let _ = std::fs::remove_file(&t.config);
            t.child.wait().ok().and_then(|s| s.code())
        });
        let _ = std::fs::remove_file(&config);
        let _ = app.emit(EXIT_EVENT, ExitPayload { run_id, code });
    });
    Ok(())
}

/// Marks a descriptor close-on-exec, so no other process the app starts
/// inherits the terminal.
#[cfg(unix)]
fn cloexec(fd: libc::c_int) -> Result<(), String> {
    // SAFETY: F_GETFD / F_SETFD on a descriptor this function's caller owns.
    let ok = unsafe {
        let flags = libc::fcntl(fd, libc::F_GETFD);
        flags != -1 && libc::fcntl(fd, libc::F_SETFD, flags | libc::FD_CLOEXEC) != -1
    };
    if ok {
        Ok(())
    } else {
        Err("Couldn't open a terminal.".into())
    }
}

/// Opens a pty and starts `claude --resume` on it, in its own session and
/// process group; returns the pty's master side and the child.
#[cfg(unix)]
fn spawn_in_pty(
    bin: &std::path::Path,
    req: &TerminalRequest,
    config: &std::path::Path,
    folder: Option<std::path::PathBuf>,
    seat: Option<&std::path::Path>,
) -> Result<(std::fs::File, std::process::Child), String> {
    use std::os::fd::FromRawFd;
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};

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
        return Err("Couldn't open a terminal.".into());
    }
    // SAFETY: openpty returned these fds and nothing else owns them.
    let master = unsafe { std::fs::File::from_raw_fd(master_fd) };
    let slave = unsafe { std::fs::File::from_raw_fd(slave_fd) };
    cloexec(master_fd)?;
    cloexec(slave_fd)?;

    let stdin = slave.try_clone().map_err(|e| e.to_string())?;
    let stdout = slave.try_clone().map_err(|e| e.to_string())?;
    let mut cmd = Command::new(bin);
    cmd.args(take_over_args(&req.session_id, config, folder.as_deref()))
        .env("TERM", "xterm-256color")
        .stdin(Stdio::from(stdin))
        .stdout(Stdio::from(stdout))
        .stderr(Stdio::from(slave));
    cmd.current_dir(folder.unwrap_or_else(std::env::temp_dir));
    super::di_runner::apply_seat(&mut cmd, seat);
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
    let child = cmd
        .spawn()
        .map_err(|e| format!("Couldn't start Claude Code: {e}"))?;
    Ok((master, child))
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
                t.kill();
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

/// The webview started (again): sessions a reload left open are killed.
#[tauri::command]
pub fn di_terminal_close_all(state: State<'_, DiTerminalState>) -> usize {
    state.kill_all()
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
            seat: None,
            agent_name: None,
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
        // Never a flag: `--resume` takes an optional value.
        for flag in ["--dangerously-skip-permissions", "-p", "_x"] {
            let mut r = req();
            r.session_id = flag.into();
            assert!(validate(&r).is_err(), "{flag}");
        }
        let mut r = req();
        r.run_id = "nope".into();
        assert!(validate(&r).is_err());
        assert_eq!(clamp_size(0, 9999), (20, 200));
        // Ids that would reach a path or an argument: no separators, no `..`.
        for bad in ["../x", "a/b", "a\\b", "..", "."] {
            let mut r = req();
            r.session_id = bad.into();
            assert!(validate(&r).is_err(), "{bad}");
        }
        for bad in ["../../../../../../../../tmp/x1234", "11111111/2222-4333-8444-555555555555", "1111111.-2222-4333-8444-555555555555"] {
            let mut r = req();
            r.run_id = bad.into();
            assert!(validate(&r).is_err(), "{bad}");
        }
        let mut r = req();
        r.claude_path = Some("/bin/sh".into());
        assert!(validate(&r).is_err(), "only a program named claude");
    }

    #[test]
    fn take_over_names_a_seat_never_a_path() {
        // CREW-6 AC11: Take over runs on the run's seat, named by its id.
        let mut r = req();
        r.seat = Some("account2".into());
        r.agent_name = Some("Kestrel".into());
        assert!(validate(&r).is_ok());
        for bad in ["../x", "/Users/x/.claude-account2", "account2/..", ""] {
            let mut r = req();
            r.seat = Some(bad.into());
            assert!(validate(&r).is_err(), "{bad:?}");
        }
        let mut r = req();
        r.agent_name = Some("\u{7}".into());
        assert!(validate(&r).is_err());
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
        cloexec(m).unwrap();
        // SAFETY: reading the flags of an fd this test owns.
        assert_ne!(
            unsafe { libc::fcntl(m, libc::F_GETFD) } & libc::FD_CLOEXEC,
            0
        );
        master.write_all(b"hi\n").unwrap();
        let mut buf = [0u8; 16];
        let n = slave.read(&mut buf).unwrap();
        assert_eq!(&buf[..n], b"hi\n");
    }
}
