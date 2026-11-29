//! NF-30 (AC3): device preferences. A write is atomic, an unreadable file reads as defaults, and the
//! chosen appearance is in place before the first frame.

use std::cell::RefCell;
use std::path::PathBuf;
use std::rc::Rc;

use moduo_app::prefs::{self, AppearancePrefs, DeviceStore, Preferences};
use moduo_ui::gpui::{self, div, prelude::*, Context, TestAppContext, Window};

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

struct Probe(Rc<RefCell<Vec<String>>>);

impl Render for Probe {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = moduo_ui::theme::appearance(cx)
            .attr("theme")
            .unwrap_or("")
            .to_string();
        self.0.borrow_mut().push(theme);
        div()
    }
}

#[gpui::test]
fn appearance_applies_before_the_first_frame(cx: &mut TestAppContext) {
    let d = dir("first-frame");
    std::fs::write(
        d.join("appearance.json"),
        br#"{"theme":"light","accent":"blue"}"#,
    )
    .unwrap();
    cx.update(moduo_ui::init);
    cx.update(|cx| prefs::init(cx, &d));
    let seen = Rc::new(RefCell::new(Vec::new()));
    let s = seen.clone();
    cx.add_window(move |_, _| Probe(s));
    cx.run_until_parked();
    assert_eq!(
        seen.borrow().first().map(String::as_str),
        Some("light"),
        "the first frame is already light"
    );
    let accent = cx.update(|cx| {
        moduo_ui::theme::appearance(cx)
            .attr("accent")
            .map(str::to_string)
    });
    assert_eq!(accent.as_deref(), Some("blue"));
}
