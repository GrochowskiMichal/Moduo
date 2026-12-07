//! Templates (NT-48, NT-54; `templates-view.tsx`, `use-template-actions.tsx`): the place (your
//! templates and the ones shared with the workspace, Projects then Tasks), the template as its own
//! editor ([`editor`]) and the template dialogs ([`dialogs`]).
//!
//! The flow, in GPUI split between the view and the app's `tasks_templates.rs`:
//! - **Read on demand.** Templates aren't in the snapshot. When the place opens, `sync` pushes
//!   [`TasksIntent::ReadTemplates`]; the app answers `Reply::Templates`, and again after each Share,
//!   Delete or Save it ran. Leaving the place closes the editor.
//! - **Opening a template** pushes `TemplateIntent::Open`; the app reads its body and answers
//!   `Reply::TemplateBody`, which opens (or refreshes) the editor. Its Save pushes
//!   `TemplateIntent::Save`; the app answers with the saved body and the list.
//! - **The dialogs are state here**, not the app's: Use… opens New task from a template (task) or
//!   New project from template (project) at once, from the list and the snapshot's projects. Their
//!   primary button pushes `SaveAs`, `ApplyTask` or `CopyProject` and closes them. Another surface
//!   opens one with `UiRequest::OpenTemplateDialog(TemplateAsk)`. `TemplateIntent::Use`,
//!   `NewProjectFromTemplate` and `Close` are no longer sent: they changed only this state.

pub mod dialogs;
pub mod editor;

use moduo_contracts::vocab::TemplateKind;
use moduo_tasks_store::templates::{template_size, Template, TemplateWithBody};
use moduo_ui::rune::{self, El};
use moduo_ui::IconName;

use crate::choices::{Choice, Choices};
use crate::host::TasksHost;
use crate::intent::{TasksIntent, TemplateIntent};
use crate::ui::{Ctx, Out, Surface, TasksUi};

pub use dialogs::{
    no_copy_reason, share_confirm_text, ProjectCopyDialog, SaveTemplateDialog,
    TaskFromTemplateDialog, TemplateDialog,
};
pub use editor::{EditorState, Line};

/// What another surface asks of Templates (`UiRequest::OpenTemplateDialog`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TemplateAsk {
    /// "Save as template…" on a task or a project; `name` is the default.
    SaveAs {
        kind: TemplateKind,
        source_id: String,
        name: String,
    },
    /// "Duplicate project…".
    Duplicate { project_id: String },
    /// "New project from template…".
    NewProject,
}

/// The page's title, the line under it and its button.
pub const TEMPLATES_TITLE: &str = "Templates";
pub const TEMPLATES_SAYS: &str =
    "Yours, and the ones shared with the workspace. Save one from a task's or a project's ⋯.";
pub const TEMPLATES_NEW_PROJECT: &str = "New project from template…";
/// The empty state.
pub const TEMPLATES_EMPTY: (&str, &str) = (
    "No templates yet",
    "Save a task or a project as a template from its ⋯. Its dates are kept as days from the start.",
);

/// What you may do with a template row.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct RowRights {
    pub mine: bool,
    pub can_use: bool,
    pub can_share: bool,
    pub can_stop: bool,
    pub can_delete: bool,
}

impl RowRights {
    /// The row has a ⋯.
    pub fn has_menu(&self) -> bool {
        self.can_share || self.can_stop || self.can_delete
    }
}

/// The Templates place's state (the old `TemplatesView`, plus the app's editor and dialog).
#[derive(Default)]
pub struct TemplatesState {
    pub list: Vec<Template>,
    /// The list was read at least once (the empty state waits for it).
    pub loaded: bool,
    /// The workspace's owner or an admin: may stop sharing or delete a shared one.
    pub is_admin: bool,
    /// The row whose ⋯ is open.
    pub menu_open: Option<String>,
    /// The template whose share waits on "Share “X”?".
    pub confirming: Option<String>,
    /// The template open as its editor.
    pub editor: Option<EditorState>,
    /// The open template dialog (one at a time).
    pub dialog: Option<TemplateDialog>,
    /// The place showed Templates at the last sync.
    here: bool,
}

fn today(ctx: &Ctx) -> String {
    ctx.clock.now.date().to_string()
}

impl TemplatesState {
    /// The workspace's templates, read on demand.
    pub fn set_templates(&mut self, list: Vec<Template>, _ctx: &Ctx) {
        if let Some(TemplateDialog::Copy(d)) = &mut self.dialog {
            if d.source.is_none() {
                d.set_templates(list.clone());
            }
        }
        if let Some(c) = &self.confirming {
            if !list.iter().any(|t| &t.id == c) {
                self.confirming = None;
            }
        }
        self.list = list;
        self.loaded = true;
        self.menu_open = None;
    }

    /// One template with its body: opens (or refreshes) the editor.
    pub fn set_template(&mut self, body: TemplateWithBody, ctx: &Ctx) {
        let can_edit = ctx.can_edit && ctx.user() == Some(body.template.owner_id.as_str());
        match &mut self.editor {
            Some(e) => e.set_template(body, can_edit),
            None => self.editor = Some(EditorState::new(body, can_edit)),
        }
    }

    /// The workspace's owner or an admin (the app knows the role).
    pub fn set_admin(&mut self, is_admin: bool) {
        self.is_admin = is_admin;
    }

    pub fn template(&self, id: &str) -> Option<&Template> {
        self.list.iter().find(|t| t.id == id)
    }

    /// The project templates, then the task templates.
    pub fn projects(&self) -> Vec<&Template> {
        self.list
            .iter()
            .filter(|t| t.kind == TemplateKind::Project)
            .collect()
    }

    pub fn tasks(&self) -> Vec<&Template> {
        self.list
            .iter()
            .filter(|t| t.kind == TemplateKind::Task)
            .collect()
    }

    /// Read, and nothing there: the empty state.
    pub fn is_empty(&self) -> bool {
        self.loaded && self.list.is_empty()
    }

    pub fn rights(&self, t: &Template, ctx: &Ctx) -> RowRights {
        let mine = ctx.user() == Some(t.owner_id.as_str());
        RowRights {
            mine,
            can_use: ctx.can_edit,
            can_share: mine && ctx.can_edit,
            can_stop: t.shared && (mine || self.is_admin),
            can_delete: mine || (t.shared && self.is_admin),
        }
    }

    // ── the list ──

    /// A row pressed, or ⋯ → Edit/Open: read its body for the editor.
    pub fn open(&mut self, id: &str, out: &mut Out) {
        self.menu_open = None;
        if let Some(t) = self.template(id) {
            out.push(TasksIntent::Template(TemplateIntent::Open {
                id: t.id.clone(),
                kind: t.kind,
            }));
        }
    }

    /// The row's ⋯ (again: closed).
    pub fn toggle_menu(&mut self, id: &str) {
        self.menu_open = (self.menu_open.as_deref() != Some(id)).then(|| id.to_string());
    }

    pub fn close_menu(&mut self) {
        self.menu_open = None;
    }

    /// "Share with the workspace…": a template from a private project asks first.
    pub fn share(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        self.menu_open = None;
        let Some(t) = self.template(id) else {
            return;
        };
        if !self.rights(t, ctx).can_share || t.shared {
            return;
        }
        if t.private_source {
            self.confirming = Some(t.id.clone());
        } else {
            out.push(share_intent(t, true));
        }
    }

    /// The share confirm's Cancel.
    pub fn cancel_share(&mut self) {
        self.confirming = None;
    }

    /// The share confirm's Share.
    pub fn confirm_share(&mut self, out: &mut Out) {
        let Some(id) = self.confirming.take() else {
            return;
        };
        if let Some(t) = self.template(&id) {
            out.push(share_intent(t, true));
        }
    }

    /// The share confirm's title and words, while it is open.
    pub fn confirm_words(&self) -> Option<(String, String)> {
        let id = self.confirming.as_deref()?;
        self.template(id).map(share_confirm_text)
    }

    /// "Stop sharing".
    pub fn stop_sharing(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        self.menu_open = None;
        if let Some(t) = self.template(id) {
            if self.rights(t, ctx).can_stop {
                out.push(share_intent(t, false));
            }
        }
    }

    /// "Delete template".
    pub fn delete(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        self.menu_open = None;
        if let Some(t) = self.template(id) {
            if self.rights(t, ctx).can_delete {
                out.push(TasksIntent::Template(TemplateIntent::Delete {
                    id: t.id.clone(),
                    kind: t.kind,
                }));
            }
        }
    }

    /// The row's ⋯ as data.
    pub fn row_menu(&self, id: &str, ctx: &Ctx) -> Choices {
        let Some(t) = self.template(id) else {
            return Choices::default();
        };
        let r = self.rights(t, ctx);
        let tid = t.id.clone();
        let mut items = vec![{
            let id = tid.clone();
            Choice::action("open", if r.mine { "Edit" } else { "Open" })
                .ui(move |t| t.templates.open(&id, &mut t.out))
        }];
        if !t.shared && r.can_share {
            let id = tid.clone();
            items.push(
                Choice::action("share", "Share with the workspace…")
                    .ui(move |t| t.templates.share(&id, &t.ctx, &mut t.out)),
            );
        }
        if r.can_stop {
            let id = tid.clone();
            items.push(
                Choice::action("unshare", "Stop sharing")
                    .ui(move |t| t.templates.stop_sharing(&id, &t.ctx, &mut t.out)),
            );
        }
        if r.can_delete {
            let id = tid;
            items.push(
                Choice::action("delete", "Delete template")
                    .icon(IconName::Trash2)
                    .destructive()
                    .ui(move |t| t.templates.delete(&id, &t.ctx, &mut t.out)),
            );
        }
        Choices::new(items)
    }

    // ── the dialogs ──

    /// Use… on a template: New task from it, or New project from it.
    pub fn use_template(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        self.menu_open = None;
        if !ctx.can_edit {
            return;
        }
        let Some(t) = self.template(id).cloned() else {
            return;
        };
        match t.kind {
            TemplateKind::Task => {
                self.dialog = Some(TemplateDialog::Apply(TaskFromTemplateDialog::new(
                    t,
                    None,
                    &ctx.snapshot.buckets,
                    &today(ctx),
                )));
            }
            TemplateKind::Project => self.open_new_project(Some(t.id), ctx, out),
        }
    }

    /// "New project from template…": the list is read again for it when Templates isn't open.
    pub fn open_new_project(&mut self, picked: Option<String>, ctx: &Ctx, out: &mut Out) {
        if !self.here {
            out.push(TasksIntent::ReadTemplates);
        }
        self.dialog = Some(TemplateDialog::Copy(ProjectCopyDialog::from_template(
            self.list.clone(),
            picked,
            &today(ctx),
        )));
    }

    /// "Duplicate project…": dated when it has a start or a target.
    pub fn open_duplicate(&mut self, project_id: &str, ctx: &Ctx) {
        let Some(b) = ctx.snapshot.buckets.iter().find(|b| b.id == project_id) else {
            return;
        };
        // Option<Option<_>>: Some(None) is a read row without the date.
        let dated =
            b.starts_on.clone().flatten().is_some() || b.target_on.clone().flatten().is_some();
        let mut d = ProjectCopyDialog::duplicate(&b.id, &b.name, dated, true, &today(ctx));
        d.set_access(ctx.can_edit);
        self.dialog = Some(TemplateDialog::Copy(d));
    }

    /// "Save as template…" on a task or a project.
    pub fn open_save_as(&mut self, kind: TemplateKind, source_id: &str, name: &str, ctx: &Ctx) {
        self.dialog = Some(TemplateDialog::Save(SaveTemplateDialog::new(
            kind,
            source_id,
            name,
            ctx.can_edit,
        )));
    }

    /// Another surface's ask.
    pub fn ask(&mut self, ask: TemplateAsk, ctx: &Ctx, out: &mut Out) {
        match ask {
            TemplateAsk::SaveAs {
                kind,
                source_id,
                name,
            } => self.open_save_as(kind, &source_id, &name, ctx),
            TemplateAsk::Duplicate { project_id } => self.open_duplicate(&project_id, ctx),
            TemplateAsk::NewProject => self.open_new_project(None, ctx, out),
        }
    }

    /// The open dialog's primary button: its intent, and it closes. Not ready: nothing.
    pub fn submit(&mut self, out: &mut Out) {
        let Some(intent) = self.dialog.as_ref().and_then(TemplateDialog::intent) else {
            return;
        };
        out.push(TasksIntent::Template(intent));
        self.dialog = None;
    }

    /// Cancel / Close / Esc.
    pub fn close_dialog(&mut self) {
        self.dialog = None;
    }

    pub fn save_dialog_mut(&mut self) -> Option<&mut SaveTemplateDialog> {
        match &mut self.dialog {
            Some(TemplateDialog::Save(d)) => Some(d),
            _ => None,
        }
    }

    pub fn copy_dialog_mut(&mut self) -> Option<&mut ProjectCopyDialog> {
        match &mut self.dialog {
            Some(TemplateDialog::Copy(d)) => Some(d),
            _ => None,
        }
    }

    pub fn apply_dialog_mut(&mut self) -> Option<&mut TaskFromTemplateDialog> {
        match &mut self.dialog {
            Some(TemplateDialog::Apply(d)) => Some(d),
            _ => None,
        }
    }

    // ── the editor ──

    /// The editor's "Templates" (back): the list again.
    pub fn close_editor(&mut self) {
        self.editor = None;
    }

    /// The editor's Save.
    pub fn save_editor(&mut self, out: &mut Out) {
        if let Some(e) = &mut self.editor {
            e.save(out);
        }
    }

    /// The editor's Use… (off while there are unsaved changes).
    pub fn use_from_editor(&mut self, ctx: &Ctx, out: &mut Out) {
        if let Some((id, _)) = self.editor.as_ref().and_then(EditorState::use_intent) {
            self.use_template(&id, ctx, out);
        }
    }
}

fn share_intent(t: &Template, shared: bool) -> TasksIntent {
    TasksIntent::Template(TemplateIntent::Share {
        id: t.id.clone(),
        kind: t.kind,
        shared,
    })
}

impl Surface for TemplatesState {
    fn sync(&mut self, ctx: &Ctx, out: &mut Out) {
        let here = ctx.place == "templates";
        if here && !self.here {
            out.push(TasksIntent::ReadTemplates);
        }
        if !here {
            self.editor = None;
            self.menu_open = None;
            self.confirming = None;
        }
        self.here = here;
    }
}

/// "Brief · 3 tasks" on a row.
pub fn row_size(t: &Template) -> String {
    template_size(t)
}

/// The place: the editor when a template is open, else the list.
pub fn templates_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `templates_view.rs` `impl Render for TemplatesView`, and
    // `tasks_templates.rs` `body`).
    rune::text("templates")
}

/// A section ("Projects", "Tasks") with its count and rows.
pub fn templates_section_view<S: TasksHost>(_t: &TasksUi, _label: &str, _list: &[&Template]) -> El {
    // TODO(rune-port): draw (old `templates_view.rs` `fn section`).
    rune::text("templates section")
}

/// One row: name, size, Shared, Use…, ⋯ and its menu.
pub fn template_row_view<S: TasksHost>(_t: &TasksUi, _template: &Template) -> El {
    // TODO(rune-port): draw (old `templates_view.rs` `fn row`).
    rune::text("template row")
}

/// "Share “X”?" under a row.
pub fn share_confirm_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `templates_view.rs` `fn share_confirm`).
    rune::text("share confirm")
}

/// The editor.
pub fn template_editor_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `template_editor.rs` `impl Render for TemplateEditor`).
    rune::text("template editor")
}

/// The editor's sections and tasks.
pub fn template_body_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `template_editor.rs` `fn body_view`).
    rune::text("template body")
}

/// The open template dialog (Save as template, Duplicate / New project, New task from).
pub fn template_dialog_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `template_dialogs.rs` `impl Render` for `SaveTemplateDialog`,
    // `ProjectCopyDialog`, `TaskFromTemplateDialog`).
    rune::text("template dialog")
}
