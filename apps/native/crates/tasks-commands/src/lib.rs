//! The Tasks commands (NT-12, `apps/app/src/features/tasks/commands/`): the intent ops and the
//! writes around them, made once per store, server, workspace and person (`CommandContext`), and
//! grouped by aggregate: `task` (create, write, patch, delete, restore, subtask, parent,
//! blockers), `drop` (a drop's write and its Undo) and `status`. No GPUI: plain `cargo test`.
//!
//! The traps this crate exists for:
//!   - **A command reads the store when it runs**, so an Undo closure never holds stale rows
//!     (`docs/architecture.md`, "Tasks data and commands").
//!   - **Every write goes through the write plan** (`moduo_tasks_core::write_plan`): the same
//!     refusals and the same "what shows at once" for an edit, a drop and a status change (AC6).
//!   - **A write on a row still saving is refused** ("Still saving"), never queued behind it; only
//!     a lone status change waits on the device behind it.
//!   - **Undo is offered once** and restores only what is still in the changed state (AC17).

mod activity;
mod bulk;
mod client_server;
mod detail_cmds;
mod drop;
mod handle_cmds;
mod import_cmds;
mod notify;
mod projects;
mod queue_cmds;
pub mod rows;
mod server;
mod shared;
mod status;
mod structure_cmds;
mod tags;
mod task;
mod templates_cmds;
mod time_cmds;
mod timer_book;
mod timer_cmds;
mod trash_cmds;
mod views_cmds;

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use jiff::tz::TimeZone;
use moduo_tasks_store::store::{Store, TasksServer};

pub use bulk::BulkWriteOptions;
pub use client_server::ClientServer;
pub use detail_cmds::DetailOp;
pub use drop::{undo_write, UndoWrite};
pub use handle_cmds::handle_with_current_key;
pub use import_cmds::{ImportHandle, ImportOp, ImportRows, IMPORT_RPCS};
pub use moduo_tasks_core::importers::run::ImportPeople;
pub use notify::{Notifier, Toast, Undo};
pub use projects::CloseChoice;
pub use server::{CommandServer, QueueEdit, StatusEdit, TrashRows};
pub use shared::{NO_EDIT, STILL_SAVING};
pub use status::Finished;
pub use task::NewTaskInput;
pub use time_cmds::TimeEntryChange;
pub use views_cmds::{NewView, ViewDirection, ViewOp, ViewServer};

/// What the commands are built from.
pub struct CommandContext<S: TasksServer, C: CommandServer> {
    pub store: Rc<Store<S>>,
    pub server: Rc<C>,
    pub user_id: String,
    pub workspace_id: String,
    /// Edit access to Tasks here (`set_can_edit` keeps it current).
    pub can_edit: bool,
    pub notifier: Rc<dyn Notifier>,
    /// The person's zone: a due day and a repeat are read in it.
    pub tz: TimeZone,
}

pub(crate) struct Ctx<S: TasksServer, C: CommandServer> {
    pub store: Rc<Store<S>>,
    pub server: Rc<C>,
    pub user_id: String,
    pub ws: String,
    pub can_edit: Cell<bool>,
    pub notifier: Rc<dyn Notifier>,
    pub tz: TimeZone,
    /// One chain per task: its drops (and their Undos) go out in order.
    pub chains: RefCell<HashMap<String, Rc<tokio::sync::Mutex<()>>>>,
    /// My open Focus run as last read here (NT-56, `timer_cmds`), this device's id on the runs
    /// it starts, and its timer book: the run whose clock runs here, the runs settled and the
    /// stretches owed (`timer_book`, kept in the data folder by the app).
    pub timer: RefCell<Option<moduo_tasks_store::focus_run::FocusRun>>,
    pub device: RefCell<String>,
    pub book: timer_book::TimerBook,
    /// Imports undone here, by id, with what their Undo said: a second Undo (the toast's and the
    /// dialog's) answers that, never a second op.
    pub undone_imports: RefCell<HashMap<String, String>>,
}

/// The commands. Cheap to clone: an Undo keeps a clone and runs the commands when pressed.
pub struct TaskCommands<S: TasksServer + 'static, C: CommandServer + 'static>(
    pub(crate) Rc<Ctx<S, C>>,
);

impl<S: TasksServer + 'static, C: CommandServer + 'static> Clone for TaskCommands<S, C> {
    fn clone(&self) -> Self {
        Self(self.0.clone())
    }
}

impl<S: TasksServer + 'static, C: CommandServer + 'static> TaskCommands<S, C> {
    pub fn new(ctx: CommandContext<S, C>) -> Self {
        let book = timer_book::TimerBook::new(&ctx.user_id);
        Self(Rc::new(Ctx {
            store: ctx.store,
            server: ctx.server,
            user_id: ctx.user_id,
            ws: ctx.workspace_id,
            can_edit: Cell::new(ctx.can_edit),
            notifier: ctx.notifier,
            tz: ctx.tz,
            chains: RefCell::default(),
            timer: RefCell::default(),
            device: RefCell::new(moduo_tasks_store::store::new_entry_id()),
            book,
            undone_imports: RefCell::default(),
        }))
    }

    /// Edit access changed (a role change): read by the next command.
    pub fn set_can_edit(&self, can_edit: bool) {
        self.0.can_edit.set(can_edit);
    }
}
