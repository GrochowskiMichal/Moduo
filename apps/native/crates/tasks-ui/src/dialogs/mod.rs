//! The Tasks dialogs, one sub-state each: a project's statuses (NT-35), the archive and delete
//! confirms (NT-57), the welcome (NT-55), drift triage (NT-35) and the view's ⋯ export menu
//! (NT-54). In GPUI each was an entity the app opened in a modal; here each is a plain field of
//! [`Dialogs`] that says whether it is open, and a surface opens one with
//! `out.request(UiRequest::OpenDialog(..))` (the rail's Archive…, the project panel's "Edit
//! statuses…" and drift mark, the app's welcome decision).
//!
//! The trap: a dialog draws the snapshot as it is now (`sync`), so an edit that lands shows in it
//! without reopening; Cancel writes nothing.

pub mod archive;
pub mod draw;
pub mod export;
pub mod statuses;
pub mod triage;
pub mod welcome;

use moduo_ui::primitives::Overlays;

use crate::host::TasksHost;
use crate::ui::{Ctx, Out, Surface, TasksUi};

pub use archive::{project_delete_lines, project_delete_text, ArchiveState, DeleteState};
pub use export::{export_choices, ExportState};
pub use statuses::StatusesState;
pub use triage::TriageState;
pub use welcome::{role_words, WelcomeState, WelcomeStep};

/// A dialog a surface (or the app) asks to open.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum OpenDialog {
    /// A project's statuses (the project panel's "Edit statuses…").
    Statuses(String),
    /// A project's drifted tasks (the project panel's drift mark).
    Triage(String),
    /// Archive… on a project: asks Won't do · Move · Keep when it has open work.
    Archive(String),
    /// Delete project…: says where its tasks go, then asks.
    DeleteProject(String),
    /// The welcome, at the role question unless it was answered (the app decides when).
    Welcome { role_answered: bool },
}

/// Every dialog's state.
#[derive(Default)]
pub struct Dialogs {
    pub statuses: StatusesState,
    pub archive: ArchiveState,
    pub delete: DeleteState,
    pub welcome: WelcomeState,
    pub triage: TriageState,
    pub export: ExportState,
}

impl Dialogs {
    /// Opens one dialog (`UiRequest::OpenDialog`).
    pub fn open(&mut self, d: OpenDialog, ctx: &Ctx, out: &mut Out) {
        match d {
            OpenDialog::Statuses(id) => self.statuses.open(&id, ctx),
            OpenDialog::Triage(id) => self.triage.open(&id, ctx),
            OpenDialog::Archive(id) => self.archive.open(&id, ctx, out),
            OpenDialog::DeleteProject(id) => self.delete.open(&id, ctx),
            OpenDialog::Welcome { role_answered } => self.welcome.open(role_answered),
        }
    }

    /// Whether any modal dialog is open (the export menu is a dropdown, not counted).
    pub fn any_open(&self) -> bool {
        self.statuses.is_open()
            || self.triage.is_open()
            || self.archive.is_open()
            || self.delete.is_open()
            || self.welcome.open
    }
}

impl Surface for Dialogs {
    fn stale(&self, ctx: &Ctx) -> bool {
        // A closed dialog reads nothing; the export menu's words follow the place.
        self.any_open() || self.export.stale(ctx)
    }

    fn sync(&mut self, ctx: &Ctx, out: &mut Out) {
        self.statuses.sync(ctx, out);
        self.archive.sync(ctx, out);
        self.delete.sync(ctx, out);
        self.triage.sync(ctx, out);
        self.export.sync(ctx, out);
    }
}

/// The open modal dialog, if any, pushed into the window's overlay layer (nothing open: nothing
/// pushed). One at a time, in this order.
pub fn dialogs_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) {
    let d = &t.dialogs;
    if d.welcome.open {
        welcome::welcome_view::<S>(t, ov);
    } else if d.statuses.is_open() {
        statuses::statuses_view::<S>(t, ov);
    } else if d.triage.is_open() {
        triage::triage_view::<S>(t, ov);
    } else if d.archive.is_open() {
        archive::archive_view::<S>(t, ov);
    } else if d.delete.is_open() {
        archive::delete_view::<S>(t, ov);
    }
}
