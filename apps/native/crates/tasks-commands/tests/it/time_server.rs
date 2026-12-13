//! NT-56 contract (AC16 its part; validator NT-41 B1): the timer runs on the server, through the
//! web app's `focus_op_run_*` ops, so web and native share the running timer. Start writes a Focus
//! run another device reads; Stop ends it and saves its stretch as one Focus entry, once; a restart
//! reads the running timer back. React: `features/focus/run.ts`, `runtime.focus.web.ts`.
//!
//! The traps: the device that runs the clock is the one that saves its time (a run stopped
//! elsewhere is saved by the device that ran it, once it reads the end); a stretch saves under the
//! run's key, so a second save of the same run counts once.

use crate::support;

use jiff::Timestamp;
use moduo_contracts::vocab::TaskTimeStatus;
use support::*;
use tokio::task::LocalSet;

async fn device(fake: &Fake, id: &str) -> Mounted {
    let m = mount(fake).await;
    m.cmds.set_device_id(id);
    m
}

fn focus_entries(fake: &Fake, task: &str) -> Vec<serde_json::Value> {
    fake.entries_of(task)
        .into_iter()
        .filter(|e| e["kind"] == "focus")
        .collect()
}

#[tokio::test]
async fn start_writes_a_focus_run_and_a_second_device_sees_it() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![task("a", "Write the brief")]);
            let one = device(&fake, "device-one").await;
            assert!(one.cmds.start_timer("a").await);
            let runs = fake.runs();
            assert_eq!(runs.len(), 1, "one run on the server");
            assert_eq!(runs[0]["status"], "running");
            assert_eq!(runs[0]["mode"], "per_task");
            assert_eq!(runs[0]["now_task_id"], "a");
            assert_eq!(runs[0]["device_id"], "device-one");
            let started = one.cmds.timer_started("a").expect("the timer runs here");
            assert_eq!(one.cmds.timer_started("b"), None);

            // Starting the running one again keeps its first start.
            assert!(one.cmds.start_timer("a").await);
            assert_eq!(fake.runs().len(), 1);
            assert_eq!(one.cmds.timer_started("a"), Some(started));

            // Another device of mine reads the same run, and reading never takes it over.
            let two = device(&fake, "device-two").await;
            assert_eq!(two.cmds.timer_started("a"), None, "not read yet");
            two.cmds.refresh_timer().await;
            assert_eq!(two.cmds.timer_started("a"), Some(started));
            assert_eq!(fake.runs()[0]["device_id"], "device-one");
            assert!(focus_entries(&fake, "a").is_empty(), "nothing saved yet");
        })
        .await;
}

#[tokio::test]
async fn stop_closes_the_run_and_adds_the_entry_once() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![task("a", "Write the brief")]);
            let one = device(&fake, "device-one").await;
            assert!(one.cmds.start_timer("a").await);
            fake.age_runs(600);
            one.cmds.refresh_timer().await;

            let saved = one
                .cmds
                .stop_timer("a")
                .await
                .expect("the stretch is saved");
            assert_eq!(saved.status, TaskTimeStatus::Saved);
            let run = fake.runs()[0].clone();
            assert_eq!(run["status"], "ended", "the run is closed on the server");
            assert_eq!(one.cmds.timer_started("a"), None);
            let entries = focus_entries(&fake, "a");
            assert_eq!(entries.len(), 1, "one Focus entry");
            let secs = entries[0]["seconds"].as_i64().unwrap();
            assert!((600..=610).contains(&secs), "the stretch it ran: {secs}");
            assert_eq!(entries[0]["run_id"], run["id"], "the entry names its run");
            assert_eq!(
                shown(&one, "a").map(|t| t.time_spent_seconds),
                saved.total_seconds,
                "the server's total shows"
            );

            // Stopped again, refreshed: nothing more is saved.
            assert!(one.cmds.stop_timer("a").await.is_none());
            one.cmds.refresh_timer().await;
            assert_eq!(focus_entries(&fake, "a").len(), 1);

            // Stopped on another device: that device only closes the run; the one that ran the
            // clock saves the stretch when it reads the end, and only once.
            assert!(one.cmds.start_timer("a").await);
            fake.age_runs(300);
            let two = device(&fake, "device-two").await;
            two.cmds.refresh_timer().await;
            assert!(two.cmds.timer_started("a").is_some());
            assert!(two.cmds.stop_timer("a").await.is_none(), "not its clock");
            assert_eq!(fake.runs()[1]["status"], "ended");
            assert_eq!(
                focus_entries(&fake, "a").len(),
                1,
                "device two saved nothing"
            );
            one.cmds.refresh_timer().await;
            assert_eq!(
                one.cmds.timer_started("a"),
                None,
                "the end reached device one"
            );
            assert_eq!(
                focus_entries(&fake, "a").len(),
                2,
                "device one saved its stretch"
            );
            one.cmds.refresh_timer().await;
            assert_eq!(focus_entries(&fake, "a").len(), 2, "once");
        })
        .await;
}

#[tokio::test]
async fn app_restart_keeps_the_running_timer() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![task("a", "Write the brief")]);
            {
                let before = device(&fake, "device-one").await;
                assert!(before.cmds.start_timer("a").await);
            }
            // The app quits; fifteen minutes later it starts again on the same device.
            fake.age_runs(900);
            let after = device(&fake, "device-one").await;
            after.cmds.refresh_timer().await;
            let at = after.cmds.timer_started("a").expect("the timer still runs");
            let ran = Timestamp::now().duration_since(at).as_secs();
            assert!(ran >= 900, "its start is the server's: {ran}s");

            let saved = after.cmds.stop_timer("a").await.expect("saved");
            assert_eq!(saved.status, TaskTimeStatus::Saved);
            let entries = focus_entries(&fake, "a");
            assert_eq!(entries.len(), 1);
            assert!(entries[0]["seconds"].as_i64().unwrap() >= 900);
        })
        .await;
}

// ── Undo on an entry (NT-56: removing or changing your own entry) ────────────

fn logged(fake: &Fake) {
    fake.add_entry(serde_json::json!({
        "id": "m1", "task_id": "a", "kind": "manual", "seconds": 3600,
        "started_at": null, "ended_at": null, "entry_on": "2026-10-13", "note": "Call",
        "reason": null, "run_id": null, "client_key": "add-m1-key", "created_at": OLD,
    }));
}

#[tokio::test]
async fn removing_an_entry_offers_undo_that_logs_it_back() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![task("a", "Write the brief")]);
            logged(&fake);
            let m = mount(&fake).await;
            let entries = m.cmds.my_time_entries("a").await;
            assert_eq!(entries.len(), 1);
            assert!(m.cmds.remove_entry_with_undo(&entries[0]).await);
            assert!(fake.entries_of("a").is_empty());
            assert_eq!(m.said.undo_labels(), vec!["Removed 1h".to_string()]);
            m.said.take_undo(0)().await;
            let back = fake.entries_of("a");
            assert_eq!(back.len(), 1, "logged back");
            assert_eq!(back[0]["kind"], "manual");
            assert_eq!(back[0]["seconds"], 3600);
            assert_eq!(back[0]["entry_on"], "2026-10-13", "on the same day");
            assert_eq!(back[0]["note"], "Call");
        })
        .await;
}

#[tokio::test]
async fn an_edits_undo_puts_the_length_back() {
    LocalSet::new()
        .run_until(async {
            let fake = Fake::new(vec![task("a", "Write the brief")]);
            logged(&fake);
            let m = mount(&fake).await;
            assert!(m.cmds.edit_entry_with_undo("a", "m1", 2700, 3600).await);
            assert_eq!(fake.entries_of("a")[0]["seconds"], 2700);
            assert_eq!(m.said.undo_labels().len(), 1, "one Undo");
            m.said.take_undo(0)().await;
            assert_eq!(fake.entries_of("a")[0]["seconds"], 3600);
        })
        .await;
}
