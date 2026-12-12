//! ND-2 (AC3): a hard crash leaves a marker the next launch reports once, with the crash report
//! macOS wrote for it; a normal quit leaves nothing.

use std::fs::{self, File};
use std::io::Write;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use moduo_health::{unclean, Facts, Health, HealthEvent, Recorder};

fn facts(build: u64) -> Facts {
    Facts {
        version: "2026.1211.0".into(),
        build,
        git_sha: "abc1234".into(),
        channel: "staging".into(),
        arch: "aarch64".into(),
        os_version: "15.2".into(),
    }
}

fn health(data: &Path, build: u64) -> (Health, Arc<Recorder>) {
    let recorder = Arc::new(Recorder::default());
    (Health::new(data, facts(build), recorder.clone()), recorder)
}

fn unclean_exits(recorder: &Recorder) -> Vec<HealthEvent> {
    recorder
        .sent()
        .into_iter()
        .filter(|e| e.name == "native_unclean_exit")
        .collect()
}

fn write_report(dir: &Path, name: &str, body: &[u8], age: Duration, now: SystemTime) {
    let path = dir.join(name);
    let mut file = File::create(&path).expect("create");
    file.write_all(body).expect("write");
    file.set_modified(now - age).expect("mtime");
}

const HOUR: Duration = Duration::from_secs(3600);

#[test]
fn a_stale_marker_reports_one_unclean_exit() {
    let data = tempfile::tempdir().expect("tempdir");
    let reports = tempfile::tempdir().expect("tempdir");
    let now = SystemTime::now();

    // A run that began and never quit: it crashed.
    let (crashed, first) = health(data.path(), 100);
    crashed.begin_run(reports.path(), now);
    assert!(
        data.path().join(unclean::MARKER).exists(),
        "a running app is marked"
    );
    assert!(
        unclean_exits(&first).is_empty(),
        "a first launch reports nothing"
    );
    let install = crashed.install_id().to_string();
    drop(crashed);

    // macOS wrote its report; others lie beside it.
    let mut big = b"{\"app_name\":\"moduo-app\"}\n".to_vec();
    big.resize(100 * 1024, b'a');
    write_report(
        reports.path(),
        "moduo-app-2026-12-10-101010.ips",
        &big,
        HOUR,
        now,
    );
    write_report(
        reports.path(),
        "moduo-app-2026-12-10-080000.ips",
        b"older",
        3 * HOUR,
        now,
    );
    write_report(
        reports.path(),
        "moduo-app-2026-12-01-080000.ips",
        b"stale",
        240 * HOUR,
        now,
    );
    write_report(
        reports.path(),
        "Safari-2026-12-10-110000.ips",
        b"other app",
        HOUR / 60,
        now,
    );
    write_report(
        reports.path(),
        "moduo-app-2026-12-10-110000.diag",
        b"not ips",
        HOUR / 60,
        now,
    );

    let (next, second) = health(data.path(), 200);
    next.begin_run(reports.path(), now);
    let sent = unclean_exits(&second);
    assert_eq!(sent.len(), 1, "one unclean exit");
    let event = &sent[0];
    assert_eq!(
        event.distinct_id, install,
        "the same install, still personless"
    );
    assert_eq!(
        event.properties["crash_report_file"],
        "moduo-app-2026-12-10-101010.ips"
    );
    let excerpt = event.properties["crash_report"]
        .as_str()
        .expect("the report");
    assert_eq!(excerpt.len(), unclean::EXCERPT_LIMIT);
    assert_eq!(unclean::EXCERPT_LIMIT, 64 * 1024);
    assert!(
        big.starts_with(excerpt.as_bytes()),
        "the report's first 64 KB"
    );
    assert_eq!(
        event.properties["crashed_build"], 100_u64,
        "the build that crashed"
    );
    assert_eq!(event.properties["build"], 200_u64);
    assert!(
        data.path().join(unclean::MARKER).exists(),
        "this run is marked"
    );

    // Reported once: a normal quit and another launch add nothing.
    next.clean_quit();
    drop(next);
    let (third, third_sent) = health(data.path(), 200);
    third.begin_run(reports.path(), now);
    assert!(unclean_exits(&third_sent).is_empty());
}

#[test]
fn a_clean_quit_leaves_no_marker() {
    let data = tempfile::tempdir().expect("tempdir");
    let reports = tempfile::tempdir().expect("tempdir");
    let now = SystemTime::now();
    write_report(
        reports.path(),
        "moduo-app-2026-12-10-101010.ips",
        b"{}",
        HOUR,
        now,
    );

    let (run, sent) = health(data.path(), 100);
    run.begin_run(reports.path(), now);
    assert!(data.path().join(unclean::MARKER).exists());
    run.clean_quit();
    assert!(
        !data.path().join(unclean::MARKER).exists(),
        "a normal quit clears it"
    );
    assert!(unclean_exits(&sent).is_empty());

    let (next, next_sent) = health(data.path(), 100);
    next.begin_run(reports.path(), now);
    assert!(
        unclean_exits(&next_sent).is_empty(),
        "quitting normally reports nothing"
    );
}

#[test]
fn a_crash_without_a_report_still_counts() {
    let data = tempfile::tempdir().expect("tempdir");
    let missing = data.path().join("no-reports-here");
    let now = SystemTime::now();
    let (run, _) = health(data.path(), 100);
    run.begin_run(&missing, now);
    drop(run);

    let (next, sent) = health(data.path(), 100);
    next.begin_run(&missing, now);
    let sent = unclean_exits(&sent);
    assert_eq!(sent.len(), 1);
    assert!(sent[0].properties.get("crash_report").is_none());
    assert!(sent[0].properties.get("crash_report_file").is_none());
}

#[test]
fn a_second_launch_leaves_the_marker_alone() {
    let data = tempfile::tempdir().expect("tempdir");
    let reports = tempfile::tempdir().expect("tempdir");
    let now = SystemTime::now();
    let (owner, _) = health(data.path(), 100);
    owner.begin_run(reports.path(), now);
    let marker = data.path().join(unclean::MARKER);
    let before = fs::read(&marker).expect("marker");

    // The single-instance second launch builds its health for panics but never begins a run.
    let (second, second_sent) = health(data.path(), 100);
    drop(second);
    assert_eq!(fs::read(&marker).expect("still there"), before);
    assert!(unclean_exits(&second_sent).is_empty());
}

#[test]
fn a_crash_report_never_names_the_home_folder() {
    let data = tempfile::tempdir().expect("tempdir");
    let reports = tempfile::tempdir().expect("tempdir");
    let now = SystemTime::now();
    let (run, _) = health(data.path(), 100);
    run.begin_run(reports.path(), now);
    drop(run);
    write_report(
        reports.path(),
        "moduo-app-2026-12-10-101010.ips",
        b"{\"procPath\":\"/Users/alice/Applications/Moduo Native.app\"}",
        HOUR,
        now,
    );

    let recorder = Arc::new(Recorder::default());
    let next =
        Health::new(data.path(), facts(100), recorder.clone()).with_home(Path::new("/Users/alice"));
    next.begin_run(reports.path(), now);
    let sent = unclean_exits(&recorder);
    let excerpt = sent[0].properties["crash_report"].as_str().expect("report");
    assert!(!excerpt.contains("/Users/alice"), "{excerpt}");
    assert!(
        excerpt.contains("~/Applications/Moduo Native.app"),
        "{excerpt}"
    );
}

#[test]
fn the_install_id_is_random_and_kept() {
    let a = tempfile::tempdir().expect("tempdir");
    let b = tempfile::tempdir().expect("tempdir");
    let (first, _) = health(a.path(), 1);
    let (again, _) = health(a.path(), 2);
    let (other, _) = health(b.path(), 1);
    assert_eq!(
        first.install_id(),
        again.install_id(),
        "kept in the data folder"
    );
    assert_ne!(first.install_id(), other.install_id(), "random per install");
    assert_eq!(first.install_id().len(), 36, "uuid-shaped");
}
