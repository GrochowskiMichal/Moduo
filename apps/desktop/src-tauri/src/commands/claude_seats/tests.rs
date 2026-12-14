//! CREW-6 (specs/anw-crew.md AC11): the Claude seats on this computer
//! (`super` is `claude_seats`).

use std::path::{Path, PathBuf};

use super::*;

/// A fresh, empty stand-in for a home folder.
fn home(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("moduo-seats-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d.canonicalize().unwrap()
}

fn signed_in(home: &Path, folder: &str) {
    std::fs::create_dir_all(home.join(folder)).unwrap();
    std::fs::write(home.join(folder).join(".claude.json"), "not json at all").unwrap();
}

#[test]
fn finds_signed_in_profiles_only() {
    let h = home("find");
    signed_in(&h, ".claude-account2");
    signed_in(&h, ".claude-account10");
    // Not signed in: the profile folder has no .claude.json.
    std::fs::create_dir_all(h.join(".claude-account3")).unwrap();
    // Not a profile: another name, a file, the default folder, no dot.
    signed_in(&h, ".claude-accountx");
    signed_in(&h, ".claude-account0");
    signed_in(&h, ".claude");
    signed_in(&h, "claude-account5");
    std::fs::write(h.join(".claude-account4"), "").unwrap();
    // A .claude.json that is a folder isn't a sign-in.
    std::fs::create_dir_all(h.join(".claude-account6/.claude.json")).unwrap();
    #[cfg(unix)]
    {
        // Never opened: an unreadable .claude.json still counts.
        use std::os::unix::fs::PermissionsExt;
        let f = h.join(".claude-account2/.claude.json");
        std::fs::set_permissions(&f, std::fs::Permissions::from_mode(0o000)).unwrap();
    }
    let seats = find_seats(&h);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let f = h.join(".claude-account2/.claude.json");
        std::fs::set_permissions(&f, std::fs::Permissions::from_mode(0o600)).unwrap();
    }
    assert_eq!(
        seats,
        vec![
            ClaudeSeat { id: "account2".into(), path: "~/.claude-account2".into() },
            ClaudeSeat { id: "account10".into(), path: "~/.claude-account10".into() },
        ],
        "signed-in profiles only, in number order"
    );
    assert!(find_seats(Path::new("/no/such/home/moduo")).is_empty());
    std::fs::remove_dir_all(&h).unwrap();
}

#[test]
fn seat_ids_are_default_or_an_account_number() {
    for good in ["default", "account1", "account2", "account10", "account999"] {
        assert!(is_seat_id(good), "{good}");
    }
    for bad in [
        "",
        "Default",
        "account",
        "account0",
        "account02",
        "account1000",
        "account2/..",
        "../account2",
        "account-2",
        "account+2",
        "account2 ",
        " account2",
        "/Users/x/.claude-account2",
        "~/.claude-account2",
    ] {
        assert!(!is_seat_id(bad), "{bad:?} should be refused");
    }
}

#[test]
fn a_seat_is_its_folder_and_a_missing_one_never_falls_back() {
    let h = home("resolve");
    std::fs::create_dir_all(h.join(".claude-account2")).unwrap();
    assert_eq!(seat_config_dir(Some(&h), "default", "Kestrel"), Ok(None), "Default: Claude Code's own");
    assert_eq!(
        seat_config_dir(Some(&h), "account2", "Kestrel"),
        Ok(Some(h.join(".claude-account2")))
    );
    assert_eq!(
        seat_config_dir(Some(&h), "account3", "Kestrel"),
        Err("Kestrel's seat ~/.claude-account3 isn't on this Mac anymore. Pick another in Settings → Crew.".into())
    );
    // A file where the folder was isn't a seat.
    std::fs::write(h.join(".claude-account4"), "").unwrap();
    assert!(seat_config_dir(Some(&h), "account4", "Kestrel").is_err());
    // No home: Default still runs, a profile can't.
    assert_eq!(seat_config_dir(None, "default", "Kestrel"), Ok(None));
    assert!(seat_config_dir(None, "account2", "Kestrel").is_err());
    for bad in ["../x", "account2/..", "/tmp", ""] {
        assert!(seat_config_dir(Some(&h), bad, "Kestrel").is_err(), "{bad:?}");
    }
    std::fs::remove_dir_all(&h).unwrap();
}
