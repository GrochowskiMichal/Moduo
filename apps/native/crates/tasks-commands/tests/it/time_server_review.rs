//! NT-56 review (validator): the timer's time is saved once, by the device that ran its clock,
//! for exactly what it ran. React: `features/focus/run.ts` (`stopHere(controlAt)`), the SQL in
//! `supabase/migrations/20261013130000_focus_runs_v3.sql`.
//!
//! The traps: an ended run naming this device was not always run here (an end writes the ending
//! device), so a restart saves only a run this device recorded as held; a takeover ends this
//! device's stretch at its control moment, on the task this device ran; a later run never
//! stretches an earlier one; a save that fails is sent again under the same key.

use crate::support;

use moduo_contracts::vocab::FocusTimerMode;
use moduo_tasks_commands::CommandServer;
use moduo_tasks_store::focus_run::FocusRunOp;
use serde_json::json;
use std::path::{Path, PathBuf};
use support::*;
use tokio::task::LocalSet;

const WEB: &str = "web-browser-1";

async fn device(fake: &Fake, id: &str) -> Mounted {
    let m = mount(fake).await;
    m.cmds.set_device_id(id);
    m
}

/// A device that keeps its timer book in `book` (the app's data folder).
async fn kept(fake: &Fake, id: &str, book: &Path) -> Mounted {
    let m = device(fake, id).await;
    m.cmds.keep_timer_at(book.to_path_buf());
    m
}

fn book(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("moduo-nt56-book-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir.join("focus-timer.json")
}

fn focus_entries(fake: &Fake, task: &str) -> Vec<serde_json::Value> {
    fake.entries_of(task)
        .into_iter()
        .filter(|e| e["kind"] == "focus")
        .collect()
}

fn seconds(fake: &Fake, task: &str) -> Vec<i64> {
    focus_entries(fake, task)
        .iter()
        .map(|e| e["seconds"].as_i64().unwrap())
        .collect()
}

fn run_id(fake: &Fake, i: usize) -> String {
    fake.runs()[i]["id"].as_str().unwrap().to_string()
}

/// The web app takes my run over (`focus_op_run_save` with `p_take`), with its state.
async fn web_takes(fake: &Fake, i: usize, state: serde_json::Value) {
    let op = FocusRunOp::Save {
        run_id: run_id(fake, i),
        device: WEB.into(),
        take: true,
        state,
    };
    fake.focus_run(op).await.unwrap();
}

/// The web app ends my run.
async fn web_ends(fake: &Fake, i: usize) {
    let op = FocusRunOp::End {
        run_id: run_id(fake, i),
        device: WEB.into(),
        state: json!({}),
    };
    fake.focus_run(op).await.unwrap();
}

async fn web_starts(fake: &Fake, task: &str) {
    let op = FocusRunOp::Start {
        workspace_id: WS.into(),
        device: WEB.into(),
        mode: FocusTimerMode::PerTask,
        state: json!({"status": "running", "now_task_id": task, "focused_seconds": 0}),
    };
    fake.focus_run(op).await.unwrap();
}

fn tasks() -> Vec<serde_json::Value> {
    vec![
        task("a", "Write the brief"),
        task("b", "Call the client"),
        task("c", "Plan"),
    ]
}

fn about(got: &[i64], want: i64) -> bool {
    got.len() == 1 && (want..=want + 10).contains(&got[0])
}

#[tokio::test]
async fn a_takeover_then_an_end_credits_up_to_the_takeover() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(tasks());
            let one = device(&fake, "device-one").await;
            assert!(one.cmds.start_timer("a").await);
            fake.age_runs(600);
            web_takes(&fake, 0, json!({})).await;
            fake.age_runs(300);
            web_ends(&fake, 0).await;
            one.cmds.refresh_timer().await;
            let got = seconds(&fake, "a");
            assert!(about(&got, 600), "only until the web took it: {got:?}");
        })
        .await;
}

#[tokio::test]
async fn stop_after_an_unread_takeover_credits_up_to_the_takeover() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(tasks());
            let one = device(&fake, "device-one").await;
            assert!(one.cmds.start_timer("a").await);
            fake.age_runs(600);
            web_takes(&fake, 0, json!({})).await;
            fake.age_runs(300);
            // Device one hasn't read the takeover yet: its Stop reads the run before ending it.
            one.cmds.stop_timer("a").await;
            assert_eq!(fake.runs()[0]["status"], "ended");
            let got = seconds(&fake, "a");
            assert!(
                about(&got, 600),
                "the web's stretch isn't booked here: {got:?}"
            );
        })
        .await;
}

#[tokio::test]
async fn a_task_moved_on_after_a_takeover_books_only_what_ran_here() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(tasks());
            let one = device(&fake, "device-one").await;
            assert!(one.cmds.start_timer("a").await);
            fake.age_runs(600);
            // The web takes over and moves on to b (Done/Next): b's clock starts then.
            let now = moduo_contracts::task_rows::iso_string(jiff::Timestamp::now());
            web_takes(
                &fake,
                0,
                json!({"now_task_id": "b", "phase_started_at": now}),
            )
            .await;
            fake.age_runs(300);
            web_ends(&fake, 0).await;
            one.cmds.refresh_timer().await;
            let got = seconds(&fake, "a");
            assert!(about(&got, 600), "a ran here for ten minutes: {got:?}");
            assert!(focus_entries(&fake, "b").is_empty(), "b ran on the web");
        })
        .await;
}

#[tokio::test]
async fn a_newer_run_never_stretches_mine() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(tasks());
            let one = device(&fake, "device-one").await;
            assert!(one.cmds.start_timer("a").await);
            fake.age_runs(600);
            web_ends(&fake, 0).await;
            // Four hours later (this laptop asleep) the web starts a new run.
            fake.age_runs(14_400);
            web_starts(&fake, "c").await;
            one.cmds.refresh_timer().await;
            let got = seconds(&fake, "a");
            assert!(about(&got, 600), "no phantom hours: {got:?}");
            assert!(focus_entries(&fake, "c").is_empty(), "c runs on the web");
        })
        .await;
}

#[tokio::test]
async fn a_web_run_stopped_here_is_never_booked_here_after_a_restart() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(tasks());
            let path = book("web-run");
            web_starts(&fake, "a").await;
            fake.age_runs(600);
            {
                let here = kept(&fake, "native-one", &path).await;
                here.cmds.refresh_timer().await;
                assert!(here.cmds.timer_started("a").is_some());
                assert!(here.cmds.stop_timer("a").await.is_none(), "the web's clock");
                assert_eq!(fake.runs()[0]["status"], "ended");
            }
            assert!(focus_entries(&fake, "a").is_empty());
            // A restart (and one without the book) reads the ended run naming this device.
            let again = kept(&fake, "native-one", &path).await;
            again.cmds.refresh_timer().await;
            let bare = device(&fake, "native-one").await;
            bare.cmds.refresh_timer().await;
            assert!(
                focus_entries(&fake, "a").is_empty(),
                "the web saved its own run"
            );
        })
        .await;
}

#[tokio::test]
async fn a_removed_entry_stays_removed_after_a_restart() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(tasks());
            let path = book("removed");
            {
                let one = kept(&fake, "device-one", &path).await;
                assert!(one.cmds.start_timer("a").await);
                fake.age_runs(600);
                assert!(one.cmds.stop_timer("a").await.is_some());
                let entry = focus_entries(&fake, "a")[0]["id"]
                    .as_str()
                    .unwrap()
                    .to_string();
                assert!(one.cmds.remove_time_entry("a", &entry, 600).await);
            }
            assert!(focus_entries(&fake, "a").is_empty());
            let again = kept(&fake, "device-one", &path).await;
            again.cmds.refresh_timer().await;
            let bare = device(&fake, "device-one").await;
            bare.cmds.refresh_timer().await;
            assert!(focus_entries(&fake, "a").is_empty(), "never put back");
        })
        .await;
}

#[tokio::test]
async fn a_run_held_here_and_ended_while_closed_is_saved_once_after_a_restart() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(tasks());
            let path = book("held");
            {
                let one = kept(&fake, "device-one", &path).await;
                assert!(one.cmds.start_timer("a").await);
            }
            fake.age_runs(600);
            web_ends(&fake, 0).await;
            let again = kept(&fake, "device-one", &path).await;
            again.cmds.refresh_timer().await;
            let got = seconds(&fake, "a");
            assert!(about(&got, 600), "the stretch it ran: {got:?}");
            let third = kept(&fake, "device-one", &path).await;
            third.cmds.refresh_timer().await;
            assert_eq!(seconds(&fake, "a").len(), 1, "once");
        })
        .await;
}

#[tokio::test]
async fn a_failed_save_after_stop_is_sent_again() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(tasks());
            let one = device(&fake, "device-one").await;
            assert!(one.cmds.start_timer("a").await);
            fake.age_runs(600);
            fake.0.time_offline.set(true);
            assert!(one.cmds.stop_timer("a").await.is_none(), "not saved");
            assert_eq!(fake.runs()[0]["status"], "ended");
            assert!(focus_entries(&fake, "a").is_empty());
            fake.0.time_offline.set(false);
            one.cmds.refresh_timer().await;
            let got = seconds(&fake, "a");
            assert!(about(&got, 600), "sent again: {got:?}");
            let key = format!("fr-{}", run_id(&fake, 0));
            assert_eq!(focus_entries(&fake, "a")[0]["client_key"], json!(key));
            one.cmds.refresh_timer().await;
            assert_eq!(seconds(&fake, "a").len(), 1, "once");
        })
        .await;
}

#[tokio::test]
async fn a_failed_save_is_sent_again_after_a_restart() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(tasks());
            let path = book("retry");
            {
                let one = kept(&fake, "device-one", &path).await;
                assert!(one.cmds.start_timer("a").await);
                fake.age_runs(600);
                fake.0.time_offline.set(true);
                assert!(one.cmds.stop_timer("a").await.is_none());
            }
            fake.0.time_offline.set(false);
            let again = kept(&fake, "device-one", &path).await;
            again.cmds.refresh_timer().await;
            let got = seconds(&fake, "a");
            assert!(about(&got, 600), "the owed stretch: {got:?}");
        })
        .await;
}

#[tokio::test]
async fn a_run_stopped_elsewhere_saves_what_device_one_ran() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(tasks());
            let one = device(&fake, "device-one").await;
            assert!(one.cmds.start_timer("a").await);
            fake.age_runs(300);
            let two = device(&fake, "device-two").await;
            two.cmds.refresh_timer().await;
            assert!(two.cmds.stop_timer("a").await.is_none(), "not its clock");
            one.cmds.refresh_timer().await;
            let got = seconds(&fake, "a");
            assert!(about(&got, 300), "device one's five minutes: {got:?}");
        })
        .await;
}
