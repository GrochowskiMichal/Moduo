//! Where Tasks plugs into the shell. The chrome holds one [`TasksSlot`] while the open workspace
//! grants Tasks; it carries the workspace's `TasksUi`, its link state and the store's snapshot
//! feed, and [`panes`] draws the module into the panels shell's left rail, centre and right panel.
//! What runs the module (the stores' thread, prefs, files, toasts) is `tasks::host`'s.

use std::sync::Arc;

use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::keys::TaskKey as Key;
use moduo_tasks_ui::root::tasks_panes;
use moduo_tasks_ui::words::clock;
use moduo_tasks_ui::{on, TasksHost, TasksUi};
use moduo_ui::primitives::{Overlays, Press};
use tokio::sync::watch;

use crate::panels::{BarMode, BarModeAction, Panes};
use crate::tasks::open::Opener;
use crate::workspaces::TaskKey;

/// The Tasks module for the open workspace.
pub struct TasksSlot {
    pub workspace_id: String,
    /// The workspace's task key as last read: links open a handle from it (NT-55).
    pub task_key: TaskKey,
    /// Edit rights (a viewer sees write controls disabled; a read-only build edits nothing).
    pub can_edit: bool,
    /// The views' state.
    pub ui: TasksUi,
    /// Inbound links (NT-55).
    pub opener: Opener,
    /// The store's snapshots, once its store is open for `opened_for` (the person).
    pub feed: Option<watch::Receiver<Arc<Snapshot>>>,
    pub opened_for: Option<String>,
    /// Tasks opened on a link (an open-by-id, a task or a place) and not from its tab since: the
    /// first visit keeps the place, the role's first view never moves it (`holdFirstView`).
    pub arrived_by_link: bool,
    /// The workspace's people have been read (or their read failed).
    pub people_read: bool,
}

impl TasksSlot {
    pub fn new(workspace_id: &str, task_key: TaskKey, can_edit: bool) -> Self {
        let mut ui = TasksUi::new(workspace_id, None, None, clock());
        ui.set_can_edit(can_edit);
        ui.detail.set_task_key(task_key.key.clone());
        Self {
            workspace_id: workspace_id.to_string(),
            task_key,
            can_edit,
            ui,
            opener: Opener::default(),
            feed: None,
            opened_for: None,
            arrived_by_link: false,
            people_read: false,
        }
    }

    /// Another workspace opened (one store per workspace; the stores keep running).
    pub fn open_workspace(&mut self, workspace_id: &str, task_key: TaskKey, can_edit: bool) {
        if workspace_id != self.workspace_id {
            *self = Self::new(workspace_id, task_key, can_edit);
            return;
        }
        self.ui.detail.set_task_key(task_key.key.clone());
        self.task_key = task_key;
        self.can_edit = can_edit;
        self.ui.set_can_edit(can_edit);
    }

    /// Opens the views afresh for this person: where they left Tasks here (`remembered`).
    pub fn start_for(&mut self, user: &str, remembered: Option<String>) {
        let mut ui = TasksUi::new(&self.workspace_id, remembered, None, clock());
        ui.set_can_edit(self.can_edit);
        ui.detail.set_task_key(self.task_key.key.clone());
        // The people may already be read for this workspace: they carry over.
        ui.set_people((*self.ui.ctx.people).clone());
        self.ui = ui;
        self.opener = Opener::default();
        self.opened_for = Some(user.to_string());
    }
}

/// The Inbox's triage (`inbox-triage.ts` TRIAGE_ACTIONS), while a task is under the cursor.
fn triage<S: TasksHost>(t: &TasksUi) -> Option<BarMode> {
    if t.place() != "inbox" || t.cursor().is_none() {
        return None;
    }
    let make = |id: &str, label: &str, key: &str, k: Key| BarModeAction {
        id: id.into(),
        label: label.into(),
        key: key.into(),
        press: Press::new(on::<S>(move |t: &mut TasksUi| {
            t.key(k);
        })),
    };
    Some(BarMode {
        label: "Triage".into(),
        actions: vec![
            make("accept", "Accept", "1", Key::TriageAccept),
            make("decline", "Decline", "2", Key::TriageDecline),
            make("duplicate", "Duplicate", "3", Key::TriageDuplicate),
            make("snooze", "Snooze", "H", Key::TriageSnooze),
        ],
    })
}

/// The Tasks frame: the rail, the centre by place, the right pane, and the bar's triage mode.
pub fn panes<S: TasksHost>(slot: &TasksSlot, ov: &mut Overlays) -> Panes {
    let p = tasks_panes::<S>(&slot.ui, ov);
    Panes {
        left: p.rail,
        center: p.centre,
        right: p.detail,
        mode: triage::<S>(&slot.ui),
    }
}
