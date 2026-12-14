//! NF-30 (AC3): device preferences. A write is atomic, an unreadable file reads as defaults, and the
//! chosen appearance is in place before the first frame.

use std::cell::RefCell;
use std::path::PathBuf;

use moduo_app::prefs::{self, AppearancePrefs, DeviceStore, Preferences};
use moduo_ui::rune::{self, Cx, El, Env, Runtime};

fn dir(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("moduo-prefs-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

#[test]
fn a_write_is_atomic_and_survives_a_crash_mid_write() {
    let d = dir("atomic");
    let path = d.join("preferences.json");
    let store: DeviceStore<Preferences> = DeviceStore::new(path.clone());
    let v1 = Preferences {
        reopen_last_workspace: false,
        ..Default::default()
    };
    store.save(&v1).unwrap();
    // A crash mid-write leaves a half-written temporary file beside the real one.
    std::fs::write(path.with_extension("json.tmp"), b"{\"reopen_last_wor").unwrap();
    assert_eq!(store.load(), v1, "the last complete write is what loads");

    let mut v2 = v1.clone();
    v2.motion = "reduced".into();
    store.save(&v2).unwrap();
    assert_eq!(store.load(), v2);
    assert!(
        !path.with_extension("json.tmp").exists(),
        "nothing half-written is left"
    );
}

#[test]
fn a_change_saves_off_the_ui_thread_and_reads_back_at_once() {
    let d = dir("soon");
    let path = d.join("nested").join("preferences.json");
    let store: DeviceStore<Preferences> = DeviceStore::new(path.clone());
    let mut v = Preferences::default();
    for motion in ["reduced", "full"] {
        v.motion = motion.into();
        store.save_soon(&v);
        // Read back before it is written: the waiting copy, never the file as it was.
        assert_eq!(store.load(), v);
    }
    moduo_app::prefs::writer::flush();
    let text = std::fs::read_to_string(&path).expect("written on flush, its folder made");
    assert!(!text.contains('\n'), "compact JSON: {text}");
    assert_eq!(
        serde_json::from_str::<Preferences>(&text).unwrap(),
        v,
        "the newest won"
    );
}

#[test]
fn an_unreadable_file_falls_back_to_defaults() {
    let d = dir("unreadable");
    let path = d.join("appearance.json");
    std::fs::write(&path, b"{ not json").unwrap();
    let store: DeviceStore<AppearancePrefs> = DeviceStore::new(path.clone());
    assert_eq!(store.load(), AppearancePrefs::default());
    // A missing file is defaults too.
    let none: DeviceStore<Preferences> = DeviceStore::new(d.join("missing.json"));
    assert_eq!(none.load(), Preferences::default());
    // One bad field falls back alone.
    std::fs::write(&path, br#"{"theme":"light","density":"enormous"}"#).unwrap();
    let a = store.load();
    assert_eq!(a.theme, "light");
    assert_eq!(a.density, AppearancePrefs::default().density);
}

thread_local! {
    static SEEN: RefCell<Vec<String>> = const { RefCell::new(Vec::new()) };
}

fn probe(_: &(), _: &mut Cx<()>) -> El {
    let theme = moduo_ui::theme::appearance()
        .attr("theme")
        .unwrap_or("")
        .to_string();
    SEEN.with(|s| s.borrow_mut().push(theme));
    rune::el()
}

#[test]
fn appearance_applies_before_the_first_frame() {
    let d = dir("first-frame");
    std::fs::write(
        d.join("appearance.json"),
        br#"{"theme":"light","accent":"blue"}"#,
    )
    .unwrap();
    prefs::init(&d);
    let mut rt = Runtime::new((), probe, (400.0, 300.0), Env::new(false, 2.0));
    rt.frame(0.0);
    assert_eq!(
        SEEN.with(|s| s.borrow().first().cloned()).as_deref(),
        Some("light"),
        "the first frame is already light"
    );
    assert_eq!(moduo_ui::theme::appearance().attr("accent"), Some("blue"));
}
