//! The runner's tests (`super` is `di_runner`).

use super::paths::{check_claude_binary, runner_temp_dir, CLAUDE_NAME};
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
    // The tests live in their own file, so mod.rs is all code.
    let code = include_str!("mod.rs");
    let start = code.split("pub struct StartRequest").nth(1).unwrap().split('}').next().unwrap();
    assert!(!start.contains("url") && !start.contains("dir"), "{start}");
}

/// An executable file (mode 755) at `path`.
fn exe(path: &Path) {
    std::fs::write(path, "").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
}

#[test]
fn claude_is_found_on_path_or_in_the_usual_folders() {
    let dir = safe_dir().join("bin");
    std::fs::create_dir_all(&dir).unwrap();
    let bin = dir.join(CLAUDE_NAME);
    exe(&bin);
    assert_eq!(find_claude(Some(dir.as_os_str()), None), Some(bin.clone()));
    let home = safe_dir().join("home");
    std::fs::create_dir_all(home.join(".local/bin")).unwrap();
    exe(&home.join(".local/bin").join(CLAUDE_NAME));
    let found = find_claude(Some(std::ffi::OsStr::new("/nonexistent")), home.to_str());
    // A machine with Homebrew's claude finds that first; otherwise the home install.
    assert!(found.is_some());
    assert!(find_claude(None, Some("relative")).is_none_or(|p| p.is_absolute()));
}

#[test]
fn claude_path_must_be_an_absolute_executable_file_named_claude() {
    let root = safe_dir().join("claude-check");
    let _ = std::fs::remove_dir_all(&root);
    std::fs::create_dir_all(root.join("versions")).unwrap();
    let good = root.join(CLAUDE_NAME);
    exe(&good);
    assert_eq!(check_claude_binary(&good), Ok(good.clone()));
    assert_eq!(validate_claude_path(Some(good.to_str().unwrap())), Ok(Some(good.clone())));
    assert_eq!(validate_claude_path(Some("  ")), Ok(None), "unset means detect");
    // The native installer's link: named claude, its target a versioned file. What runs is the target.
    #[cfg(unix)]
    {
        let target = root.join("versions/2.1.0");
        exe(&target);
        let link_dir = root.join("link");
        std::fs::create_dir_all(&link_dir).unwrap();
        std::os::unix::fs::symlink(&target, link_dir.join("claude")).unwrap();
        assert_eq!(check_claude_binary(&link_dir.join("claude")), Ok(target.clone()));
        // A symlink named otherwise is refused even when its target is fine.
        std::os::unix::fs::symlink(&good, root.join("sh")).unwrap();
        assert!(check_claude_binary(&root.join("sh")).is_err());
    }
    // Not executable, a folder, missing, relative, or another name: all refused.
    let plain = root.join("plain");
    std::fs::create_dir_all(&plain).unwrap();
    std::fs::write(plain.join(CLAUDE_NAME), "").unwrap();
    #[cfg(unix)]
    assert!(check_claude_binary(&plain.join(CLAUDE_NAME)).is_err(), "no execute bit");
    let folder = root.join("folder");
    std::fs::create_dir_all(folder.join(CLAUDE_NAME)).unwrap();
    assert!(check_claude_binary(&folder.join(CLAUDE_NAME)).is_err(), "a folder");
    let traversal = format!("{}/versions/../{CLAUDE_NAME}", root.display());
    assert_eq!(check_claude_binary(Path::new(&traversal)), Ok(good.clone()), "canonicalized");
    for bad in ["claude", "./claude", "bin/claude", "/bin/sh", "/no/such/dir/claude", "/usr/bin/env", ""] {
        assert!(validate_claude_path(Some(bad)).map(|p| p.is_some()) != Ok(true), "{bad} should be refused");
    }
    std::fs::remove_dir_all(&root).unwrap();
}

#[test]
fn project_folder_is_canonical_and_a_directory() {
    let root = safe_dir().join("folder-check");
    let _ = std::fs::remove_dir_all(&root);
    std::fs::create_dir_all(root.join("proj")).unwrap();
    let real = root.join("proj");
    let dotted = format!("{}/proj/../proj", root.display());
    assert_eq!(validate_folder(&dotted), Ok(real.clone()), "`..` is resolved");
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(&real, root.join("alias")).unwrap();
        assert_eq!(validate_folder(&root.join("alias").to_string_lossy()), Ok(real.clone()), "symlinks resolved");
    }
    std::fs::write(root.join("file"), "").unwrap();
    assert!(validate_folder(&root.join("file").to_string_lossy()).is_err(), "a file isn't a folder");
    assert!(validate_folder("proj").is_err(), "relative");
    std::fs::remove_dir_all(&root).unwrap();
}

#[test]
fn connector_configs_live_in_the_apps_temp_folder_with_rust_made_names() {
    let a = new_config_path().unwrap();
    let b = new_config_path().unwrap();
    let dir = runner_temp_dir().unwrap();
    assert_ne!(a, b, "a fresh name each time");
    for p in [&a, &b] {
        assert_eq!(p.parent(), Some(dir.as_path()));
        let name = p.file_name().unwrap().to_str().unwrap();
        let id = name.strip_prefix("mcp-").and_then(|n| n.strip_suffix(".json")).unwrap();
        assert!(is_uuid(id), "{name}");
        assert!(!name.contains(RUN), "the run id isn't in the name");
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let meta = std::fs::symlink_metadata(&dir).unwrap();
        assert!(meta.file_type().is_dir());
        assert_eq!(meta.permissions().mode() & 0o077, 0, "only this user");
    }
    write_private(&a, "{}").unwrap();
    assert!(write_private(&a, "{}").is_err(), "never writes over an existing file");
    std::fs::remove_file(&a).unwrap();
}

#[test]
fn ids_used_in_paths_or_arguments_have_no_separators_or_dots() {
    for bad in ["../x", "..", ".", "a/b", "a\\b", "-x", "_x", "a.b", ""] {
        assert!(!is_session_id(bad), "{bad} should be refused");
    }
    assert!(is_session_id("0b6f7a2e-1111-4222-8333-944455556666"));
    for bad in ["../../../../../../../../../../tmp/x", "11111111-2222-4333-8444-55555555555/", "11111111-2222-4333-8444-5555555555.."] {
        assert!(!is_uuid(bad), "{bad} should be refused");
    }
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
    let code = [include_str!("mod.rs"), include_str!("paths.rs"), include_str!("store.rs")].concat();
    for needle in ["\".claude", "/.claude", "credentials.json", "ANTHROPIC_API_KEY", "api.anthropic.com", "home_dir"] {
        assert!(!code.contains(needle), "the runner must not touch {needle}");
    }
}

#[test]
fn temp_config_is_private_to_the_user() {
    let path = new_config_path().unwrap();
    write_private(&path, "{}").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
    }
    std::fs::remove_file(&path).unwrap();
}
