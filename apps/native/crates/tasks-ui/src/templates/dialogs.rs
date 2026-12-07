//! The small dialogs of templates and "Duplicate project…" (NT-48; `template-dialogs.tsx`): Save as
//! template, New project from template / Duplicate project, and New task from a template. Each
//! builds one `TemplateIntent`; [`super::TemplatesState::submit`] pushes it and closes the dialog
//! (in GPUI the app closed it when the command was sent).
//!
//! The traps: a copy needs Edit on its source (D15-11), so without it the dialog says why and offers
//! only Close; the name is trimmed and capped at 120; "Starts on" shows only when there are dates.
//! Dates are day keys (`YYYY-MM-DD`) the drawing's date field sets through `set_start`/`set_date`.

use moduo_contracts::model::Bucket;
use moduo_contracts::vocab::TemplateKind;
use moduo_tasks_store::templates::{copy_name, template_size, Template};
use moduo_ui::primitives::DateFieldState;
use moduo_ui::rune::TextEdit;

use crate::intent::TemplateIntent;

const NAME_CAP: usize = 120;

/// Why a copy isn't offered (D15-11).
pub fn no_copy_reason(kind: TemplateKind) -> &'static str {
    match kind {
        TemplateKind::Task => "You need edit access to this task to save it as a template.",
        TemplateKind::Project => "You need edit access to this project to copy it.",
    }
}

/// Trimmed and capped at 120 characters.
pub fn capped(s: &str) -> String {
    s.trim().chars().take(NAME_CAP).collect()
}

/// The share confirm for a template saved from a private project (`use-template-actions.tsx`):
/// its title and what it says.
pub fn share_confirm_text(t: &Template) -> (String, String) {
    let n = t.facts.tasks;
    let tasks = format!("{n} {}", if n == 1 { "task" } else { "tasks" });
    (
        format!("Share “{}”?", t.name),
        format!(
            "This includes {tasks} from a private project. Everyone in the workspace who uses Tasks will see them."
        ),
    )
}

/// One open template dialog.
// One at a time, held once: the size of a variant is no cost worth a box.
#[allow(clippy::large_enum_variant)]
#[derive(Clone, Debug)]
pub enum TemplateDialog {
    Save(SaveTemplateDialog),
    Copy(ProjectCopyDialog),
    Apply(TaskFromTemplateDialog),
}

impl TemplateDialog {
    /// What its primary button sends, when it is ready.
    pub fn intent(&self) -> Option<TemplateIntent> {
        match self {
            TemplateDialog::Save(d) => d.intent(),
            TemplateDialog::Copy(d) => d.intent(),
            TemplateDialog::Apply(d) => d.intent(),
        }
    }
}

// ── Save as template ─────────────────────────────────────────────────────────

/// "Save as template" (the detail header's ⋯, a project's ⋯).
#[derive(Clone, Debug)]
pub struct SaveTemplateDialog {
    pub kind: TemplateKind,
    pub source_id: String,
    /// May you copy it (Edit on it)?
    pub access: bool,
    pub name: TextEdit,
}

impl SaveTemplateDialog {
    pub fn new(kind: TemplateKind, source_id: &str, default_name: &str, access: bool) -> Self {
        Self {
            kind,
            source_id: source_id.into(),
            access,
            name: TextEdit::new(capped(default_name)),
        }
    }

    /// Save template is pressable.
    pub fn ready(&self) -> bool {
        self.access && !self.name.text.trim().is_empty()
    }

    pub fn intent(&self) -> Option<TemplateIntent> {
        self.ready().then(|| TemplateIntent::SaveAs {
            kind: self.kind,
            source_id: self.source_id.clone(),
            name: capped(&self.name.text),
        })
    }

    /// What a template of this kind keeps.
    pub fn hint(&self) -> &'static str {
        match self.kind {
            TemplateKind::Task => "Keeps the task and its subtasks, tags, priority, estimate and dates (as days from the start). Comments, time and done states stay here.",
            TemplateKind::Project => "Keeps the statuses, sections and open tasks, with their dates as days from the start. Nothing done, commented or tracked.",
        }
    }

    pub fn cancel_label(&self) -> &'static str {
        if self.access {
            "Cancel"
        } else {
            "Close"
        }
    }
}

// ── Duplicate project… / New project from template… ─────────────────────────

/// "Duplicate project…" (a project's source) or "New project from template…" (a list to pick).
#[derive(Clone, Debug)]
pub struct ProjectCopyDialog {
    /// Duplicate: the source project's id and name.
    pub source: Option<(String, String)>,
    /// From template: the project templates to pick from.
    pub templates: Vec<Template>,
    pub picked: Option<String>,
    pub access: bool,
    /// The source has dates: "Starts on" shows.
    pub dated: bool,
    /// The source has people: "Keep who's assigned" shows.
    pub people: bool,
    pub keep_people: bool,
    pub name: TextEdit,
    /// The start day (`YYYY-MM-DD`), None for "No dates".
    pub start: Option<String>,
    /// The "Starts on" field's own state (the drawing's `DateField`).
    pub start_field: DateFieldState,
}

/// A date field holding a day key.
fn day_field(day: Option<&str>) -> DateFieldState {
    DateFieldState::new(day.and_then(|d| d.parse().ok()))
}

impl ProjectCopyDialog {
    /// "Duplicate project…": the name starts as "… (copy)"; `today` is the default start.
    pub fn duplicate(
        project_id: &str,
        project_name: &str,
        dated: bool,
        people: bool,
        today: &str,
    ) -> Self {
        Self {
            source: Some((project_id.into(), project_name.into())),
            templates: vec![],
            picked: None,
            access: true,
            dated,
            people,
            keep_people: true,
            name: TextEdit::new(copy_name(project_name)),
            start: Some(today.to_string()),
            start_field: day_field(Some(today)),
        }
    }

    /// "New project from template…": the project templates to pick from, `picked` first.
    pub fn from_template(templates: Vec<Template>, picked: Option<String>, today: &str) -> Self {
        let mut d = Self {
            source: None,
            templates: vec![],
            picked: None,
            access: true,
            dated: false,
            people: false,
            keep_people: true,
            name: TextEdit::new(""),
            start: Some(today.to_string()),
            start_field: day_field(Some(today)),
        };
        d.set_templates(templates);
        if let Some(p) = picked {
            d.pick(&p);
        }
        d
    }

    /// The list read again: project templates only; the pick stays when it is still there.
    pub fn set_templates(&mut self, templates: Vec<Template>) {
        self.templates = templates
            .into_iter()
            .filter(|t| t.kind == TemplateKind::Project)
            .collect();
        if let Some(p) = &self.picked {
            if !self.templates.iter().any(|t| &t.id == p) {
                self.picked = None;
            }
        }
    }

    pub fn set_access(&mut self, access: bool) {
        self.access = access;
    }

    /// A template picked: its name, its dates and people.
    pub fn pick(&mut self, id: &str) {
        let Some(t) = self.templates.iter().find(|t| t.id == id) else {
            return;
        };
        self.picked = Some(t.id.clone());
        self.dated = t.facts.dated;
        self.people = t.facts.people;
        self.name.replace_text(t.name.clone());
    }

    pub fn set_start(&mut self, day: Option<String>) {
        self.start = day;
    }

    pub fn set_keep_people(&mut self, on: bool) {
        self.keep_people = on;
    }

    /// Without Edit on the source project: only the reason and Close.
    pub fn blocked(&self) -> bool {
        self.source.is_some() && !self.access
    }

    pub fn ready(&self) -> bool {
        !self.name.text.trim().is_empty()
            && match &self.source {
                Some(_) => self.access,
                None => self.picked.is_some(),
            }
    }

    pub fn intent(&self) -> Option<TemplateIntent> {
        self.ready().then(|| TemplateIntent::CopyProject {
            template_id: self.source.is_none().then(|| self.picked.clone()).flatten(),
            project_id: self.source.as_ref().map(|s| s.0.clone()),
            name: capped(&self.name.text),
            starts_on: self.start.clone().filter(|_| self.dated),
            keep_people: if self.people { self.keep_people } else { true },
        })
    }

    /// The title and the line under it.
    pub fn heading(&self) -> (String, &'static str) {
        match &self.source {
            Some((_, n)) => (
                format!("Duplicate “{n}”"),
                "Copies its statuses, sections and open tasks. Nothing done, commented or tracked.",
            ),
            None => (
                "New project from template".to_string(),
                "Makes a project with the template's statuses, sections and tasks.",
            ),
        }
    }

    /// Each template to pick: its id and "Name · size".
    pub fn template_rows(&self) -> Vec<(String, String)> {
        self.templates
            .iter()
            .map(|t| (t.id.clone(), format!("{} · {}", t.name, template_size(t))))
            .collect()
    }

    pub fn create_label(&self) -> &'static str {
        if self.source.is_some() {
            "Duplicate"
        } else {
            "Create project"
        }
    }

    pub fn cancel_label(&self) -> &'static str {
        if self.blocked() {
            "Close"
        } else {
            "Cancel"
        }
    }
}

/// From template, with no project templates.
pub const NO_PROJECT_TEMPLATES: &str =
    "No project templates yet. Save one from a project's ⋯ → Save as template.";

// ── New task from a template ────────────────────────────────────────────────

/// "New task from “X”": its title, a project (or the Inbox), and a date when it has dates.
#[derive(Clone, Debug)]
pub struct TaskFromTemplateDialog {
    pub template: Template,
    /// The template's own project, when you can still add tasks there.
    pub default_project: Option<String>,
    /// The projects to file it in (live, not system), as (id, name).
    pub projects: Vec<(String, String)>,
    /// The chosen project (None: the Inbox).
    pub project: Option<String>,
    pub title: TextEdit,
    /// The day (`YYYY-MM-DD`), when the template has dates.
    pub date: Option<String>,
    /// The date field's own state (the drawing's `DateField`).
    pub date_field: DateFieldState,
}

impl TaskFromTemplateDialog {
    pub fn new(
        template: Template,
        default_project: Option<String>,
        projects: &[Bucket],
        today: &str,
    ) -> Self {
        let first = template
            .facts
            .title
            .clone()
            .unwrap_or_else(|| template.name.clone());
        let date = template.facts.dated.then(|| today.to_string());
        Self {
            project: default_project.clone(),
            default_project,
            projects: projects
                .iter()
                .filter(|p| !p.is_system && p.archived_at.is_none() && p.deleted_at.is_none())
                .map(|p| (p.id.clone(), p.name.clone()))
                .collect(),
            title: TextEdit::new(first),
            date_field: day_field(date.as_deref()),
            date,
            template,
        }
    }

    /// A project picked (None: the Inbox).
    pub fn set_project(&mut self, id: Option<String>) {
        self.project = id;
    }

    pub fn set_date(&mut self, day: Option<String>) {
        self.date = day;
    }

    /// The places to pick, Inbox first: (id, the element key's tail, name).
    pub fn places(&self) -> Vec<(Option<String>, String, String)> {
        std::iter::once((None, "inbox".to_string(), "Inbox".to_string()))
            .chain(
                self.projects
                    .iter()
                    .map(|(id, n)| (Some(id.clone()), id.clone(), n.clone())),
            )
            .collect()
    }

    pub fn ready(&self) -> bool {
        !self.title.text.trim().is_empty()
    }

    pub fn intent(&self) -> Option<TemplateIntent> {
        self.ready().then(|| TemplateIntent::ApplyTask {
            template_id: self.template.id.clone(),
            title: self.title.text.trim().to_string(),
            // The template's own project keeps its section too (the server's default).
            project_id: (self.project != self.default_project).then(|| self.project.clone()),
            date: self.date.clone().filter(|_| self.template.facts.dated),
        })
    }

    pub fn heading(&self) -> String {
        format!("New task from “{}”", self.template.name)
    }

    pub fn size(&self) -> String {
        template_size(&self.template)
    }

    /// The date field's label: "Due" when its dates count from the due date.
    pub fn date_label(&self) -> &'static str {
        if self.template.facts.anchor.as_deref() == Some("due") {
            "Due"
        } else {
            "Starts on"
        }
    }
}
