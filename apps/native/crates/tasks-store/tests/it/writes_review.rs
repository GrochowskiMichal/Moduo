//! NT-8 review: paths the ported cases don't reach. A capture whose store stopped before it could
//! queue it is kept in the person's copy (never only reported as queued), and a check-off that
//! fails after a session drop lands in the copy after the store's last write, not under it.
//!
//! The trap: "queued" must always mean kept somewhere.

use crate::support;

use moduo_sync_kernel::registry::{DisposeOpts, RegisteredStore};
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{Sent, StatusInput};
use serde_json::json;
use support::*;
use tokio::task::{spawn_local, LocalSet};

#[tokio::test]
async fn a_capture_made_after_its_store_stopped_is_kept_in_the_copy() {
    let server = Fake::new();
    let (_dir, copies) = copies();
    let (store, hold) = make_store(&server, &copies);
    persisted(&store).await;
    hold.release();
    store.dispose(DisposeOpts {
        persist: true,
        erase: false,
    });
    let made = store
        .send_create(with(task("tmp-late"), json!({"title": "Late"})), false)
        .await
        .unwrap();
    assert!(made.queued);
    let kept: Vec<String> = copied_outbox(&copies, ME, WS)
        .await
        .iter()
        .map(|e| e.task_id().to_string())
        .collect();
    assert_eq!(kept, ["late"]);
}

#[tokio::test]
async fn a_check_off_failing_after_a_session_drop_lands_after_the_stores_last_write() {
    LocalSet::new()
        .run_until(async {
            let server = Fake::new();
            server.set(
                SyncTable::Tasks,
                vec![with(task("a"), json!({"updated_at": at(5)}))],
            );
            let (_dir, copies) = copies();
            let people = People::new(&server, &copies);
            let store = people.store(ME, WS);
            let hold = store.acquire();
            settled(&store).await;
            let mut held = server.hold_next_status();
            let sent = spawn_local({
                let store = store.clone();
                async move {
                    store
                        .send_status(StatusInput::new("a", "done", json!({"status": "done"})))
                        .await
                }
            });
            tokio::task::yield_now().await;
            // Not a sign-out: the store stops and writes its copy once more.
            people.lifecycle.attach_user(None).await.unwrap();
            hold.release();
            held.fail();
            assert_eq!(sent.await.unwrap(), Ok(Sent::Queued));
            store.when_persisted().await;
            assert_eq!(copied_outbox(&copies, ME, WS).await.len(), 1);
        })
        .await;
}
