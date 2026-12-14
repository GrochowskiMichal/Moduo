//! ND-7, AC8: the apply protocol on fake bundles. Each app is a folder with an Info.plist and a
//! shell script for its executable that writes its Rune ready receipt or never does. A fake
//! launcher runs the script straight away (no Launch Services), so it all runs offline.

mod common;

use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use common::{good_offer, settings, Fake, FakeMac, BUNDLE_NAME};
use moduo_updater::{
    apply, at_launch, rejected_builds, release_retained, take_rolled_back, Answer, Applied,
    ApplyError, Job, Launch, Launcher, Outcome, Updater,
};

const ID: &str = "com.moduo.test";

/// A fake app at `app`: `Contents/Resources/which` says which one it is, and its executable
/// runs `script` (with `$$` its pid and `$RUNE_READY_DIR` set by the launcher).
fn fake_app(app: &Path, which: &str, build: u64, script: &str) {
    let contents = app.join("Contents");
    std::fs::create_dir_all(contents.join("MacOS")).unwrap();
    std::fs::create_dir_all(contents.join("Resources")).unwrap();
    std::fs::write(contents.join("Resources/which"), which).unwrap();
    let plist = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>{ID}</string>
<key>CFBundleExecutable</key><string>app</string>
<key>CFBundleVersion</key><string>{build}</string>
</dict></plist>
"#
    );
    std::fs::write(contents.join("Info.plist"), plist).unwrap();
    let exe = contents.join("MacOS/app");
    std::fs::write(&exe, format!("#!/bin/sh\n{script}\n")).unwrap();
    Command::new("/bin/chmod")
        .arg("+x")
        .arg(&exe)
        .status()
        .unwrap();
}

/// Writes the ready receipt once `$GO` exists, then stays up.
const READY: &str = r#"echo started > "$STARTED"
while [ ! -f "$GO" ]; do sleep 0.05; done
printf '{"pid":%d,"bundle_id":"com.moduo.test","ready_ms":5}' $$ > "$RUNE_READY_DIR/com.moduo.test.$$"
exec sleep 30"#;

/// Starts and never gets ready.
const NEVER_READY: &str = r#"echo started > "$STARTED"
exec sleep 30"#;

fn which(app: &Path) -> String {
    std::fs::read_to_string(app.join("Contents/Resources/which")).unwrap_or_default()
}

/// Runs an app's executable directly, as `open -n --env RUNE_READY_DIR=…` would, and keeps
/// what it opened (which app, in order) and the processes, to stop them.
#[derive(Clone, Default)]
struct FakeLaunch {
    root: PathBuf,
    opened: Arc<Mutex<Vec<String>>>,
    children: Arc<Mutex<Vec<Child>>>,
    quits: Arc<Mutex<usize>>,
}

impl FakeLaunch {
    fn new(root: &Path) -> FakeLaunch {
        FakeLaunch {
            root: root.to_path_buf(),
            ..FakeLaunch::default()
        }
    }

    fn started(&self) -> PathBuf {
        self.root.join("started")
    }

    fn go(&self) -> PathBuf {
        self.root.join("go")
    }

    fn stop_all(&self) {
        for child in self.children.lock().unwrap().iter_mut() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

impl Launcher for FakeLaunch {
    fn open(&self, app: &Path, ready_dir: &Path, _after: Option<u32>) -> std::io::Result<()> {
        self.opened.lock().unwrap().push(which(app));
        let child = Command::new(app.join("Contents/MacOS/app"))
            .env("RUNE_READY_DIR", ready_dir)
            .env("STARTED", self.started())
            .env("GO", self.go())
            .spawn()?;
        self.children.lock().unwrap().push(child);
        Ok(())
    }

    fn quit(&self, _app: &Path) -> bool {
        *self.quits.lock().unwrap() += 1;
        self.stop_all();
        true
    }
}

struct Setup {
    _tmp: tempfile::TempDir,
    root: PathBuf,
    live: PathBuf,
    dir: PathBuf,
    data: PathBuf,
}

/// Build 100 installed at `<root>/Moduo Native.app`, build 200 staged and verified beside it.
fn setup(new_script: &str) -> Setup {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().canonicalize().unwrap();
    let live = root.join(BUNDLE_NAME);
    fake_app(&live, "old", 100, READY);
    let dir = root.join(format!(".{BUNDLE_NAME}.update-200"));
    fake_app(&dir.join(BUNDLE_NAME), "new", 200, new_script);
    std::fs::write(dir.join(".verified"), "200\n").unwrap();
    let data = root.join("data");
    std::fs::create_dir_all(&data).unwrap();
    Setup {
        _tmp: tmp,
        root,
        live,
        dir,
        data,
    }
}

fn job(s: &Setup, after: Option<u32>) -> Job {
    Job {
        live: s.live.clone(),
        dir: s.dir.clone(),
        build: 200,
        after,
        data_dir: s.data.clone(),
    }
}

fn wait_for(path: &Path, within: Duration) {
    let until = Instant::now() + within;
    while !path.exists() {
        assert!(Instant::now() < until, "{} never appeared", path.display());
        std::thread::sleep(Duration::from_millis(20));
    }
}

#[test]
fn swaps_and_keeps_the_old_until_ready() {
    let s = setup(READY);
    let launch = FakeLaunch::new(&s.root);
    // The old app is still quitting when the supervisor starts.
    let mut old = Command::new("/bin/sleep").arg("0.5").spawn().unwrap();
    let old_pid = old.id();
    let reaper = std::thread::spawn(move || old.wait());
    let j = job(&s, Some(old_pid));
    let l = launch.clone();
    let began = Instant::now();
    let supervisor = std::thread::spawn(move || apply(&j, &l, Duration::from_secs(10)));

    wait_for(&launch.started(), Duration::from_secs(10));
    assert!(
        began.elapsed() >= Duration::from_millis(400),
        "the new app opened before the old one had quit"
    );
    // Swapped in one move: the new app is live, the old one waits in the staging folder.
    assert_eq!(which(&s.live), "new");
    assert_eq!(
        which(&s.dir.join(BUNDLE_NAME)),
        "old",
        "the old app is kept until ready"
    );
    assert!(s.root.join(format!(".{BUNDLE_NAME}.install.lock")).exists());

    std::fs::write(launch.go(), "").unwrap();
    let applied = supervisor.join().unwrap().expect("applied");
    reaper.join().unwrap().unwrap();
    assert!(matches!(applied, Applied::Ready { .. }), "{applied:?}");
    assert_eq!(which(&s.live), "new");
    assert!(
        !s.dir.exists(),
        "the old app is deleted once the new one is ready"
    );
    assert_eq!(*launch.opened.lock().unwrap(), vec!["new".to_owned()]);
    assert_eq!(
        *launch.quits.lock().unwrap(),
        0,
        "a ready app is never quit"
    );
    assert!(rejected_builds(&s.data).is_empty());
    assert_eq!(take_rolled_back(&s.data), None);
    launch.stop_all();
}

#[test]
fn rolls_back_when_never_ready() {
    let s = setup(NEVER_READY);
    let launch = FakeLaunch::new(&s.root);
    let began = Instant::now();
    let applied = apply(&job(&s, None), &launch, Duration::from_secs(1)).expect("ran");
    assert!(matches!(applied, Applied::RolledBack { .. }), "{applied:?}");
    assert!(
        began.elapsed() >= Duration::from_secs(1),
        "it waited for the receipt"
    );
    // The new app was asked to quit (never killed by the supervisor), the old one put back
    // and opened again.
    assert_eq!(*launch.quits.lock().unwrap(), 1);
    assert_eq!(which(&s.live), "old");
    assert_eq!(
        *launch.opened.lock().unwrap(),
        vec!["new".to_owned(), "old".to_owned()]
    );
    assert!(
        !s.dir.exists(),
        "the failed build is not left beside the app"
    );
    launch.stop_all();
}

#[test]
fn a_build_that_exits_at_once_rolls_back_too() {
    let s = setup("exit 1");
    let launch = FakeLaunch::new(&s.root);
    let applied = apply(&job(&s, None), &launch, Duration::from_secs(1)).expect("ran");
    assert!(matches!(applied, Applied::RolledBack { .. }), "{applied:?}");
    assert_eq!(which(&s.live), "old");
    launch.stop_all();
}

#[tokio::test]
async fn marks_a_rolled_back_build_bad() {
    let s = setup(NEVER_READY);
    let launch = FakeLaunch::new(&s.root);
    let j = job(&s, None);
    let l = launch.clone();
    let applied = tokio::task::spawn_blocking(move || apply(&j, &l, Duration::from_secs(1)))
        .await
        .unwrap()
        .expect("ran");
    launch.stop_all();
    assert!(matches!(applied, Applied::RolledBack { .. }));
    assert!(rejected_builds(&s.data).contains(&200));
    // The reopened app says so once.
    assert_eq!(take_rolled_back(&s.data), Some(200));
    assert_eq!(take_rolled_back(&s.data), None);

    // The updater (ND-6) never fetches it again on this Mac.
    let mut settings = settings(&s.root.join("next"));
    settings.data_dir = Some(s.data.clone());
    let fake = Fake::answering(vec![Ok(Answer::Offer(good_offer()))]);
    let mac = FakeMac::signed(&settings);
    let updater = Updater::new(settings, fake.clone(), mac);
    assert_eq!(updater.check().await, Outcome::UpToDate);
    assert_eq!(fake.download_count(), 0);
}

#[test]
fn the_job_round_trips_through_its_arguments() {
    let s = setup(READY);
    let j = job(&s, Some(4242));
    let back = Job::from_args(j.to_args()).expect("parses");
    assert_eq!(back, j);
    assert!(Job::from_args(Vec::new()).is_err());
}

#[test]
fn a_launch_hands_off_a_verified_update_and_cleans_only_ours() {
    let s = setup(READY);
    let stale = s.root.join(format!(".{BUNDLE_NAME}.update-150"));
    fake_app(&stale.join(BUNDLE_NAME), "stale", 150, READY);
    std::fs::write(stale.join(".verified"), "150\n").unwrap();
    let partial = s.root.join(format!(".{BUNDLE_NAME}.update-300"));
    fake_app(&partial.join(BUNDLE_NAME), "partial", 300, READY); // no .verified: cut off
    let download = s.root.join(format!(".{BUNDLE_NAME}.download-300"));
    std::fs::write(&download, "half").unwrap();
    let install = s.root.join(format!(".{BUNDLE_NAME}.install-x1"));
    std::fs::create_dir_all(&install).unwrap();
    let someone_else = s.root.join(".Other.app.update-1");
    std::fs::create_dir_all(&someone_else).unwrap();

    match at_launch(&s.live, 100, &s.data) {
        Launch::Apply(job) => {
            assert_eq!(job.build, 200);
            assert_eq!(job.dir, s.dir);
            assert_eq!(job.live, s.live);
        }
        other => panic!("expected a hand-off, got {other:?}"),
    }
    assert!(s.dir.exists(), "the update to apply is kept");
    for gone in [&stale, &partial, &download, &install] {
        assert!(!gone.exists(), "{} should be cleaned", gone.display());
    }
    assert!(
        someone_else.exists(),
        "another app's folders are never touched"
    );
}

#[test]
fn a_launch_skips_a_bad_or_older_update_and_an_install_in_progress() {
    // Marked bad on this Mac: not applied, cleaned.
    let s = setup(READY);
    moduo_updater::mark_bad(&s.data, 200);
    assert!(matches!(at_launch(&s.live, 100, &s.data), Launch::Run));
    assert!(!s.dir.exists());

    // The folder holds an older app than the running one (a swap cut off by power loss).
    let s = setup(READY);
    assert!(matches!(at_launch(&s.live, 200, &s.data), Launch::Run));
    assert!(!s.dir.exists());

    // A supervisor holds the install lock: nothing is touched.
    let s = setup(READY);
    let lock = std::fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(s.root.join(format!(".{BUNDLE_NAME}.install.lock")))
        .unwrap();
    lock.lock().unwrap();
    assert!(matches!(at_launch(&s.live, 100, &s.data), Launch::Run));
    assert!(
        s.dir.exists(),
        "a retained bundle is never swept during an install"
    );
}

#[test]
fn a_failure_before_the_swap_reopens_the_old_app_and_drops_the_build() {
    let s = setup(READY);
    std::fs::remove_file(s.dir.join(".verified")).unwrap(); // cut off before it was verified
    let launch = FakeLaunch::new(&s.root);
    // The old app quit for this (its pid is gone).
    let result = apply(&job(&s, Some(4_000_000)), &launch, Duration::from_secs(1));
    assert_eq!(result, Err(ApplyError::NotStaged));
    assert_eq!(which(&s.live), "old", "nothing was swapped");
    assert_eq!(*launch.opened.lock().unwrap(), vec!["old".to_owned()]);
    assert!(
        rejected_builds(&s.data).contains(&200),
        "no launch tries it again"
    );
    assert!(!s.dir.exists());
    launch.stop_all();
}

#[test]
fn the_old_app_kept_for_a_build_goes_only_once_that_build_is_ready() {
    // A swap to 200 whose supervisor stopped mid-wait: 200 is live, 100 kept in the folder.
    let s = setup(READY);
    moduo_swap::exchange(&s.dir.join(BUNDLE_NAME), &s.live).unwrap();
    assert_eq!(which(&s.live), "new");
    assert!(matches!(at_launch(&s.live, 200, &s.data), Launch::Run));
    assert!(s.dir.exists(), "kept at launch, before 200 drew its window");
    release_retained(&s.live, 200, &s.data);
    assert!(!s.dir.exists(), "deleted once 200 is ready");

    // A build marked bad (its swap back failed) keeps the old app: it's all there is.
    let s = setup(READY);
    moduo_swap::exchange(&s.dir.join(BUNDLE_NAME), &s.live).unwrap();
    moduo_updater::mark_bad(&s.data, 200);
    release_retained(&s.live, 200, &s.data);
    assert!(matches!(at_launch(&s.live, 200, &s.data), Launch::Run));
    assert!(s.dir.exists());
}
