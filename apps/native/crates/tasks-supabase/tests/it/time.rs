//! TV-D3 contract: tracked time goes through `tasks_op_track_time` and the totals through
//! `tasks_time_totals`, one to one from `apps/app/src/lib/runtime.web.time.test.ts` (all 6), against
//! the fake server.
//!
//! The trap: argument names are `p_*` and copied from `runtime.web.tasks.ts`; an Undo sends no
//! seconds; a missing op fails loudly and nothing ever writes the old time column on the task row.

use std::sync::Arc;

use moduo_auth::{Auth, FixedClock, MemoryStore, Session, SessionStore, User};
use moduo_contracts::vocab::{TaskTimeAction, TaskTimeStatus};
use moduo_supabase::testing::Fake;
use moduo_supabase::Client;
use moduo_tasks_store::time::{TaskTimeResult, TaskTimeTotals, TrackTimeInput};
use moduo_tasks_supabase::time::TimeOps;
use serde_json::{json, Value};

const TRACK: &str = "/rest/v1/rpc/tasks_op_track_time";
const TOTALS: &str = "/rest/v1/rpc/tasks_time_totals";

async fn signed_in(fake: &Fake) -> Client {
    let store = Arc::new(MemoryStore::default());
    store
        .save(&Session {
            access_token: "at-1".into(),
            refresh_token: "rt-1".into(),
            expires_at: 2_000_000_000,
            user: User {
                id: "u1".into(),
                email: None,
            },
        })
        .unwrap();
    let auth = Arc::new(Auth::new(
        &fake.url,
        "pub-key",
        store,
        Arc::new(FixedClock::at(1_900_000_000)),
    ));
    auth.restore().await.unwrap();
    Client::new(&fake.url, "pub-key", auth)
}

fn body(fake: &Fake, path: &str) -> Value {
    serde_json::from_str(&fake.last(path).expect("a request").body).unwrap()
}

fn missing(f: &str) -> String {
    json!({"code": "PGRST202", "message": format!("Could not find the function public.{f} in the schema cache")})
        .to_string()
}

/// Never a task-row write.
fn no_task_writes(fake: &Fake) {
    assert_eq!(fake.count("/rest/v1/tasks"), 0);
}

fn input(action: TaskTimeAction, seconds: f64) -> TrackTimeInput {
    TrackTimeInput {
        seconds: Some(seconds),
        ..TrackTimeInput::new("w1", "t1", action)
    }
}

// ── trackTime (TV-D3) ────────────────────────────────────────────────────────

#[tokio::test]
async fn sends_a_focus_stretch_with_its_key_and_end_and_maps_the_answer() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    let answer = json!({"status": "saved", "task_id": "t1", "entry_id": "e1",
        "total_seconds": 160, "my_seconds": 60, "my_waiting_seconds": 0});
    fake.answer(TRACK, 200, &answer.to_string());
    let got = TimeOps::new(&client)
        .track_time(&TrackTimeInput {
            ended_at: Some("2026-10-08T10:30:00.000Z".into()),
            key: Some("save-key-1".into()),
            ..input(TaskTimeAction::Focus, 60.0)
        })
        .await
        .unwrap();
    assert_eq!(fake.count(TRACK), 1);
    assert_eq!(
        body(&fake, TRACK),
        json!({"p_workspace_id": "w1", "p_task_id": "t1", "p_action": "focus", "p_seconds": 60,
            "p_ended_at": "2026-10-08T10:30:00.000Z", "p_client_key": "save-key-1",
            "p_entry_id": null})
    );
    assert_eq!(
        got,
        TaskTimeResult {
            status: TaskTimeStatus::Saved,
            task_id: "t1".into(),
            entry_id: Some("e1".into()),
            total_seconds: Some(160),
            my_seconds: Some(60),
            my_waiting_seconds: Some(0),
        }
    );
    no_task_writes(&fake);
}

#[tokio::test]
async fn undoes_an_adjustment_by_its_entry_and_a_gone_task_has_no_totals() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    fake.answer(
        TRACK,
        200,
        &json!({"status": "gone", "task_id": "t1"}).to_string(),
    );
    let got = TimeOps::new(&client)
        .track_time(&TrackTimeInput {
            entry_id: Some("e1".into()),
            ..input(TaskTimeAction::Undo, 900.0)
        })
        .await
        .unwrap();
    let sent = body(&fake, TRACK);
    assert_eq!(sent["p_action"], "undo");
    assert_eq!(sent["p_seconds"], Value::Null);
    assert_eq!(sent["p_entry_id"], "e1");
    assert_eq!(got.status, TaskTimeStatus::Gone);
    assert_eq!(got.entry_id, None);
    assert_eq!(got.total_seconds, None);
}

#[tokio::test]
async fn a_missing_op_fails_loudly_nothing_writes_the_old_time_column() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    fake.answer(TRACK, 404, &missing("tasks_op_track_time"));
    let e = TimeOps::new(&client)
        .track_time(&input(TaskTimeAction::Focus, 60.0))
        .await
        .unwrap_err();
    assert!(format!("{e:?}").contains("tasks_op_track_time"), "{e:?}");
    no_task_writes(&fake);
}

#[tokio::test]
async fn any_other_error_is_thrown_with_the_servers_words() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    let refusal = json!({"code": "42501", "message": "You don't have access to this task."});
    fake.answer(TRACK, 403, &refusal.to_string());
    let e = TimeOps::new(&client)
        .track_time(&input(TaskTimeAction::Focus, 5.0))
        .await
        .unwrap_err();
    assert!(
        format!("{e:?}").contains("You don't have access to this task."),
        "{e:?}"
    );
    no_task_writes(&fake);
}

// ── listTimeTotals (TV-D3) ───────────────────────────────────────────────────

#[tokio::test]
async fn maps_each_tasks_total_and_the_callers_share() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    let rows = json!([{"task_id": "t1", "total_seconds": 270, "my_seconds": 150,
        "my_waiting_seconds": 0, "my_seconds_since": 90}]);
    fake.answer(TOTALS, 200, &rows.to_string());
    let got = TimeOps::new(&client)
        .time_totals("w1", Some("2026-10-05T00:00:00Z"))
        .await
        .unwrap();
    assert_eq!(
        got,
        vec![TaskTimeTotals {
            task_id: "t1".into(),
            total_seconds: 270,
            my_seconds: 150,
            my_waiting_seconds: 0,
            my_seconds_since: Some(90),
        }]
    );
    assert_eq!(
        body(&fake, TOTALS),
        json!({"p_workspace_id": "w1", "p_since": "2026-10-05T00:00:00Z"})
    );
}

#[tokio::test]
async fn a_missing_function_fails_loudly_instead_of_reading_as_no_time() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    fake.answer(TOTALS, 404, &missing("tasks_time_totals"));
    let e = TimeOps::new(&client)
        .time_totals("w1", None)
        .await
        .unwrap_err();
    assert!(format!("{e:?}").contains("tasks_time_totals"), "{e:?}");
}
