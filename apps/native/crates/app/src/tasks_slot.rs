//! Where Tasks plugs into the shell. The chrome holds one [`TasksSlot`] while the open workspace
//! grants Tasks, and draws [`panes`] into the panels shell's left rail, centre and right panel.
//!
//! TODO(rune-port): mount tasks-ui. `moduo-tasks-ui` does not build yet, so the slot is an empty
//! three-panel frame. To mount it:
//!   - give `TasksSlot` a `ui: moduo_tasks_ui::TasksUi` (`TasksUi::new(workspace, remembered,
//!     link, clock)`), made here and moved on in [`TasksSlot::open_workspace`];
//!   - `impl moduo_tasks_ui::TasksHost for AppState` in `window.rs`: `tasks()` reaches this slot
//!     through `signed → gate → chrome → tasks`, `run(intents)` sends them to the Tasks stores'
//!     thread with `can_edit`, the user and the workspace;
//!   - draw its rail, centre and detail views in [`panes`], its bar mode into `Panes::mode`, and
//!     its keys from the right panel's `on_key` (the `hotkeys::Scope::Panel` bindings);
//!   - drain its replies and publish its store's sync state into `AppState::sync` from
//!     `window::poll`; register its device copies in the `DeviceDataRegistry` at start-up;
//!   - call `perf::first_rows` when the first rows draw.

use moduo_ui::rune::{self, El};
use moduo_ui::Token;

use crate::panels::Panes;
use crate::workspaces::TaskKey;

/// The Tasks module for the open workspace.
#[derive(Clone, Debug)]
pub struct TasksSlot {
    pub workspace_id: String,
    /// The workspace's task key as last read: links open a handle from it (NT-55).
    pub task_key: TaskKey,
    /// Edit rights (a viewer sees write controls disabled; a read-only build edits nothing).
    pub can_edit: bool,
}

impl TasksSlot {
    pub fn new(workspace_id: &str, task_key: TaskKey, can_edit: bool) -> Self {
        Self {
            workspace_id: workspace_id.to_string(),
            task_key,
            can_edit,
        }
    }

    /// Another workspace opened (one store per workspace; the stores keep running).
    pub fn open_workspace(&mut self, workspace_id: &str, task_key: TaskKey, can_edit: bool) {
        self.workspace_id = workspace_id.to_string();
        self.task_key = task_key;
        self.can_edit = can_edit;
    }
}

fn empty(key: &str) -> El {
    rune::el()
        .key(key)
        .w_full()
        .h_full()
        .fill(moduo_ui::theme::c(Token::Card))
}

/// The Tasks frame: empty panes until tasks-ui mounts.
pub fn panes(slot: &TasksSlot) -> Panes {
    Panes {
        left: empty("tasks-rail"),
        center: empty("tasks-center").label(format!("Tasks · {}", slot.workspace_id)),
        right: empty("tasks-detail"),
        mode: None,
    }
}
