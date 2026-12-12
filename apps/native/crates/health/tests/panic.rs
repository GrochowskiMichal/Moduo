//! ND-2 (AC3), after review: a panic is sent once (as `$exception`), never again as an unclean
//! exit; a crash report goes out once; a report can't be linked beyond the install.

use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use moduo_health::{report, unclean, Facts, Health, HealthEvent, Recorder};

fn facts() -> Facts {
    Facts {
        version: "2026.1211.0".into(),
        build: 100,
        git_sha: "abc1234".into(),
        channel: "staging".into(),
        arch: "aarch64".into(),
        os_version: "15.2".into(),
    }
}

fn health(data: &Path) -> (Health, Arc<Recorder>) {
    let recorder = Arc::new(Recorder::default());
    (Health::new(data, facts(), recorder.clone()), recorder)
}

fn unclean_exits(recorder: &Recorder) -> Vec<HealthEvent> {
    recorder
        .sent()
        .into_iter()
        .filter(|e| e.name == "native_unclean_exit")
        .collect()
}

#[test]
fn a_panic_exit_is_not_also_an_unclean_exit() {
    let data = tempfile::tempdir().expect("tempdir");
    let reports = tempfile::tempdir().expect("tempdir");
    let (run, _) = health(data.path());
    run.begin_run(reports.path(), SystemTime::now());
    run.note_panic();
    drop(run);

    let (next, sent) = health(data.path());
    next.begin_run(reports.path(), SystemTime::now());
    assert!(unclean_exits(&sent).is_empty());
    assert!(
        data.path().join(unclean::MARKER).exists(),
        "this run is marked"
    );
}

#[test]
fn a_second_launch_never_marks_a_panic() {
    let data = tempfile::tempdir().expect("tempdir");
    let reports = tempfile::tempdir().expect("tempdir");
    let (owner, _) = health(data.path());
    owner.begin_run(reports.path(), SystemTime::now());
    let (second, _) = health(data.path());
    second.note_panic();
    second.clean_quit();
    drop(second);
    drop(owner);

    // The owner crashed: still reported.
    let (next, sent) = health(data.path());
    next.begin_run(reports.path(), SystemTime::now());
    assert_eq!(unclean_exits(&sent).len(), 1);
}

#[test]
fn a_crash_report_is_sent_once() {
    let data = tempfile::tempdir().expect("tempdir");
    let reports = tempfile::tempdir().expect("tempdir");
    let now = SystemTime::now();
    std::fs::write(reports.path().join("moduo-app-2026-12-10-101010.ips"), "{}").expect("write");
    let file = std::fs::File::options()
        .write(true)
        .open(reports.path().join("moduo-app-2026-12-10-101010.ips"))
        .expect("open");
    file.set_modified(now - Duration::from_secs(60))
        .expect("mtime");

    let mut with_report = 0;
    for _ in 0..3 {
        let (run, sent) = health(data.path());
        run.begin_run(reports.path(), now);
        with_report += unclean_exits(&sent)
            .iter()
            .filter(|e| e.properties.contains_key("crash_report"))
            .count();
    }
    assert_eq!(with_report, 1, "two crashes, one report");
}

#[test]
fn machine_ids_and_escaped_home_paths_are_blanked() {
    let ips = r#"{"crashReporterKey" : "8C1A-KEY", "bootSessionUUID":"B007", "procPath" : "\/Users\/alice\/Downloads\/Moduo Native.app"}"#;
    let out =
        report::without_machine_ids(&report::without_home(ips, Some(Path::new("/Users/alice"))));
    assert!(!out.contains("8C1A-KEY"), "{out}");
    assert!(!out.contains("B007"), "{out}");
    assert!(!out.contains("alice"), "{out}");
    assert!(out.contains(r#""crashReporterKey" : """#), "{out}");
    assert!(out.contains(r#"~\/Downloads"#), "{out}");
}
