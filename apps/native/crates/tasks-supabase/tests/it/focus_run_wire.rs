//! NT-56 review (nit): the run ops go out as the web client sends them (`runtime.focus.web.ts`):
//! `focus_op_run_start`, `focus_op_run_save` and `focus_op_run_end` with its `p_*` names and
//! the table's state keys, and the reads straight from `focus_runs` (my latest; one by its id).

use std::sync::Arc;

use moduo_auth::{Auth, FixedClock, MemoryStore, Session, SessionStore, User};
use moduo_contracts::vocab::FocusTimerMode;
use moduo_supabase::testing::Fake;
use moduo_supabase::Client;
use moduo_tasks_store::focus_run::{focus_run_row_to_model, focus_run_to_row, FocusRunOp};
use moduo_tasks_supabase::focus_run::FocusRunOps;
use serde_json::{json, Value};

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

fn row() -> Value {
    json!({
        "id": "r1", "workspace_id": "w1", "user_id": "u1", "status": "running",
        "mode": "per_task", "started_at": "2026-10-13T10:00:00.000Z", "ended_at": null,
        "now_task_id": "t1", "phase_started_at": "2026-10-13T10:00:00.000Z", "paused_at": null,
        "focused_seconds": 0, "device_id": "device-one", "control_at": "2026-10-13T10:00:00.000Z",
        "seen_at": "2026-10-13T10:00:00.000Z",
    })
}

fn body(fake: &Fake, path: &str) -> Value {
    serde_json::from_str(&fake.last(path).expect("a request").body).unwrap()
}

#[tokio::test]
async fn the_run_ops_go_out_as_the_web_apps() {
    let fake = Fake::start().await;
    let client = signed_in(&fake).await;
    for f in [
        "focus_op_run_start",
        "focus_op_run_save",
        "focus_op_run_end",
    ] {
        fake.answer(&format!("/rest/v1/rpc/{f}"), 200, &row().to_string());
    }
    fake.answer("/rest/v1/focus_runs", 200, &json!([row()]).to_string());
    let ops = FocusRunOps::new(&client);

    let state = json!({"status": "running", "now_task_id": "t1", "focused_seconds": 0});
    let start = FocusRunOp::Start {
        workspace_id: "w1".into(),
        device: "device-one".into(),
        mode: FocusTimerMode::PerTask,
        state: state.clone(),
    };
    let run = ops.run(&start).await.unwrap().expect("the run");
    assert_eq!(run.id, "r1");
    assert_eq!(
        body(&fake, "/rest/v1/rpc/focus_op_run_start"),
        json!({"p_workspace_id": "w1", "p_device": "device-one", "p_mode": "per_task",
               "p_state": state})
    );

    let save = FocusRunOp::Save {
        run_id: "r1".into(),
        device: "device-one".into(),
        take: false,
        state: json!({"status": "running", "focused_seconds": 60}),
    };
    ops.run(&save).await.unwrap();
    assert_eq!(
        body(&fake, "/rest/v1/rpc/focus_op_run_save"),
        json!({"p_run_id": "r1", "p_device": "device-one", "p_take": false,
               "p_state": {"status": "running", "focused_seconds": 60}})
    );

    let end = FocusRunOp::End {
        run_id: "r1".into(),
        device: "device-one".into(),
        state: json!({"focused_seconds": 600}),
    };
    ops.run(&end).await.unwrap();
    assert_eq!(
        body(&fake, "/rest/v1/rpc/focus_op_run_end"),
        json!({"p_run_id": "r1", "p_device": "device-one", "p_state": {"focused_seconds": 600}})
    );

    // The reads: my latest run, and one run by its id; never an rpc.
    assert!(ops.run(&FocusRunOp::Latest).await.unwrap().is_some());
    let latest = fake.last("/rest/v1/focus_runs").unwrap();
    assert_eq!(latest.method, "GET");
    assert!(
        latest.query.contains("order=started_at.desc"),
        "{}",
        latest.query
    );
    assert!(latest.query.contains("limit=1"), "{}", latest.query);
    let get = FocusRunOp::Get {
        run_id: "r1".into(),
    };
    assert_eq!(
        ops.run(&get).await.unwrap().map(|r| r.id),
        Some("r1".into())
    );
    let one = fake.last("/rest/v1/focus_runs").unwrap();
    assert!(one.query.contains("id=eq.r1"), "{}", one.query);
    assert!(!one.query.contains("order="), "{}", one.query);
}

#[test]
fn a_kept_run_reads_back_as_it_was() {
    let run = focus_run_row_to_model(&row()).unwrap();
    assert_eq!(focus_run_row_to_model(&focus_run_to_row(&run)), Some(run));
}
