//! What every command shares (`shared.ts`): why an edit can't start, how a refused write says so,
//! "is this task still saving", the write plan's context read from the store now, and one chain
//! per task for its drops.
//!
//! The traps it exists for:
//!   - **Still saving is refused, not queued.** A task the server doesn't have yet (a `tmp-` id, or
//!     a capture waiting in the outbox, the one a flush is sending too) takes no live write: sent,
//!     the server refuses it and the capture lands without it (HV-15 509-2). Offline nothing goes
//!     live, so a capture waiting on the device is no reason then: the command says "Offline".
//!   - **Read now.** The plan context, the task and its subtasks come from the store's snapshot
//!     when the command runs, never from a render.

use std::collections::{HashMap, HashSet};
use std::rc::Rc;
use std::sync::Arc;

use jiff::Timestamp;
use moduo_contracts::model::Task;
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_core::is_unsaved_task_id;
use moduo_tasks_core::write_plan::{
    children_by_parent_of, OverlayChange, WritePlanContext, WriteRefusal,
};
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{LiveChange, OutboxEntry, Overlay, ServerError, TasksServer};
use serde_json::Value;

use crate::rows::change_fields;
use crate::{CommandServer, Ctx, Toast};

pub const NO_EDIT: &str = "You don't have edit access to Tasks in this workspace.";
pub const STILL_SAVING: &str = "Still saving that task — try again in a moment.";
const OFFLINE_WHY: &str =
    "This change needs a connection. Captures and check-offs wait on this device and sync when you're back.";

impl<S: TasksServer, C: CommandServer> Ctx<S, C> {
    pub fn say(&self, toast: Toast) {
        self.notifier.toast(toast);
    }

    pub fn say_error(&self, message: &str) {
        self.say(Toast::error(message));
    }

    /// A change that can't wait for the network: said once, never queued.
    pub fn say_offline(&self) {
        self.say(Toast::info("Offline").with_description(OFFLINE_WHY));
    }

    /// Say why a write didn't go through. A lost connection is "Offline", and the store holds
    /// further edits until it's back.
    pub fn failed(&self, e: &ServerError, fallback: &str) {
        match e {
            ServerError::Network => {
                self.store.went_offline();
                self.say_offline();
            }
            ServerError::Refused(why) if !why.is_empty() => self.say_error(why),
            ServerError::Refused(_) => self.say_error(fallback),
        }
    }

    pub fn offline(&self) -> bool {
        self.store.snapshot().offline
    }

    /// Every task the copy has: live projects' and archived ones'.
    pub fn all_tasks(&self) -> Vec<Task> {
        let snap = self.store.snapshot();
        snap.tasks
            .iter()
            .chain(snap.archived_tasks.iter())
            .cloned()
            .collect()
    }

    /// The tasks of live projects, as shown now (shared: never a copy of every task).
    pub fn live_tasks(&self) -> Arc<Vec<Task>> {
        self.store.snapshot().tasks.clone()
    }

    pub fn find(&self, id: &str) -> Option<Task> {
        let snap = self.store.snapshot();
        snap.tasks
            .iter()
            .chain(snap.archived_tasks.iter())
            .find(|t| t.id == id)
            .cloned()
    }

    pub fn find_live(&self, id: &str) -> Option<Task> {
        self.store
            .snapshot()
            .tasks
            .iter()
            .find(|t| t.id == id)
            .cloned()
    }

    fn queued_creates(&self) -> HashSet<String> {
        self.store
            .outbox()
            .iter()
            .filter(|e| matches!(e, OutboxEntry::Create { .. }))
            .map(|e| e.task_id().to_string())
            .collect()
    }

    /// A capture of this task waits in the outbox (or a flush is sending it now).
    pub fn is_queued_create(&self, id: &str) -> bool {
        self.queued_creates().contains(id)
    }

    /// A task the server doesn't have yet (`stillSaving`).
    pub fn still_saving(&self, id: &str) -> bool {
        is_unsaved_task_id(id) || (!self.offline() && self.is_queued_create(id))
    }

    /// `still_saving`, said: true when the write must not start.
    pub fn saving_blocked(&self, id: &str) -> bool {
        if !self.still_saving(id) {
            return false;
        }
        self.say_error(STILL_SAVING);
        true
    }

    /// Why an edit can't start now (said once).
    pub fn edit_blocked(&self) -> bool {
        if !self.can_edit.get() {
            self.say_error(NO_EDIT);
            return true;
        }
        if self.offline() {
            self.say_offline();
            return true;
        }
        false
    }

    /// A task of an archived project is read-only until it's unarchived (TV-U6): said once.
    pub fn archived_blocked(&self, id: &str) -> bool {
        let snap = self.store.snapshot();
        let Some(task) = snap.archived_tasks.iter().find(|t| t.id == id) else {
            return false;
        };
        let name = snap
            .archived_buckets
            .iter()
            .find(|b| b.id == task.bucket_id)
            .map(|b| b.name.clone());
        self.say_error(&format!(
            "Unarchive “{}” to change its tasks.",
            name.as_deref().unwrap_or("its project")
        ));
        true
    }

    /// Say why a planned write can't start (a deleted task's is quiet).
    pub fn say_refused(&self, reason: WriteRefusal, project_name: Option<&str>) {
        match reason {
            WriteRefusal::NoEdit => self.say_error(NO_EDIT),
            WriteRefusal::StillSaving => self.say_error(STILL_SAVING),
            WriteRefusal::Archived => self.say_error(&format!(
                "Unarchive “{}” to change its tasks.",
                project_name.unwrap_or("its project")
            )),
            WriteRefusal::Deleted => {}
        }
    }

    /// What a write is planned against, read from the store now.
    pub fn plan_context(&self) -> WritePlanContext {
        let snap = self.store.snapshot();
        let offline = snap.offline;
        let queued = self.queued_creates();
        let buckets_by_id: HashMap<_, _> = snap
            .buckets
            .iter()
            .chain(snap.archived_buckets.iter())
            .map(|b| (b.id.clone(), b.clone()))
            .collect();
        WritePlanContext {
            user_id: Some(self.user_id.clone()),
            can_edit: self.can_edit.get(),
            archived_task_ids: snap.archived_tasks.iter().map(|t| t.id.clone()).collect(),
            buckets_by_id,
            statuses: snap.statuses.as_ref().clone(),
            subtasks_by_parent: children_by_parent_of(&snap.tasks),
            still_saving: Some(Box::new(move |id: &str| {
                is_unsaved_task_id(id) || (!offline && queued.contains(id))
            })),
            queue_rows: snap.queue.as_ref().clone(),
            my_queue_entries: snap
                .queue
                .iter()
                .filter(|e| e.user_id == self.user_id)
                .cloned()
                .collect(),
            now: Timestamp::now(),
            zone: self.tz.iana_name().unwrap_or("UTC").to_string(),
        }
    }

    /// One task's chain: its drops go out one after another.
    pub fn chain(&self, task_id: &str) -> Rc<tokio::sync::Mutex<()>> {
        self.chains
            .borrow_mut()
            .entry(task_id.to_string())
            .or_default()
            .clone()
    }

    /// A chain's turn ended: with nobody else holding or waiting on it, the entry goes.
    pub fn release_chain(&self, task_id: &str, chain: Rc<tokio::sync::Mutex<()>>) {
        let mut chains = self.chains.borrow_mut();
        // Ours and the map's: nobody waits behind it.
        if Rc::strong_count(&chain) == 2 {
            chains.remove(task_id);
        }
    }

    /// Take the queue rows the server dropped with a write out of the copy.
    pub fn forget_queue(&self, row_ids: &[String]) {
        for id in row_ids {
            self.store
                .apply_live(SyncTable::Queue, LiveChange::Delete(id.clone()));
        }
    }

    /// Take tasks now out of my sight out of the copy.
    pub fn forget_tasks(&self, ids: &[String]) {
        for id in ids {
            self.store
                .apply_live(SyncTable::Tasks, LiveChange::Delete(id.clone()));
        }
    }
}

pub fn task_patch(id: &str, change: &TaskChange) -> Overlay {
    Overlay::patch(SyncTable::Tasks, id, Value::Object(change_fields(change)))
}

/// The plan's overlay changes as the store's.
pub fn overlays(changes: &[OverlayChange]) -> Vec<Overlay> {
    changes
        .iter()
        .map(|c| match c {
            OverlayChange::TaskPatch { id, fields } => task_patch(id, fields),
            OverlayChange::QueueRemove { id } => Overlay::remove(SyncTable::Queue, id),
        })
        .collect()
}

/// A status as an Undo compares it: the exact `key|statusId`, not just the category (a teammate's
/// move to another status of the same category is a newer change Undo keeps).
pub fn status_exact(t: &Task) -> String {
    format!(
        "{}|{}",
        moduo_tasks_core::statuses::status_key_of(t).as_str(),
        t.status_id.as_deref().unwrap_or("")
    )
}

/// A task's status as it was, for an Undo: its own status when it has one (`statusBack`).
pub fn status_back(before: &Task) -> TaskChange {
    let category = before.category();
    TaskChange {
        status_id: before.status_id.clone().filter(|s| !s.is_empty()).map(Some),
        status_category: Some(Some(category)),
        status: Some(category.legacy_status()),
        ..TaskChange::default()
    }
}
