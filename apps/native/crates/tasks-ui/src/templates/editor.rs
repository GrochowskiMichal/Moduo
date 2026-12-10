//! The template as its own editor (NT-48; `template-editor.tsx`): marked *Template*, its name, and
//! for a project template its sections and tasks (a task template its task and subtasks). Changes
//! are kept here until Save; untitled tasks are left out on Save. Editing a template never changes
//! what was made from it.
//!
//! The trap: Save sends only what changed (`TemplatePatch`: the name, the body or both), and the
//! body is the server's own JSON with the edits applied, so fields this build doesn't edit survive.
//!
//! Each line is a `TextEdit` the drawing binds with a lens ([`EditorState::field_mut`]); after an
//! edit the drawing calls [`EditorState::line_edited`], which copies the text into the draft.

use std::collections::HashMap;

use moduo_contracts::vocab::TemplateKind;
use moduo_tasks_store::templates::{TemplateBody, TemplatePatch, TemplateWithBody};
use moduo_ui::rune::TextEdit;

use crate::intent::{TasksIntent, TemplateIntent};
use crate::ui::Out;

/// One editable line of the body.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Line {
    /// A section, by its position.
    Section(usize),
    /// A task, by its index in the body.
    Task(usize),
}

impl Line {
    /// The element key of its field.
    pub fn key(self) -> String {
        match self {
            Line::Section(i) => format!("template-section-{i}-name"),
            Line::Task(i) => format!("template-task-{i}-title"),
        }
    }
}

/// One task line as the editor shows it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OutlineRow {
    pub index: usize,
    pub depth: usize,
    pub placeholder: &'static str,
    /// A task template's own task can't be removed.
    pub removable: bool,
}

/// The editor's state (the old `TemplateEditor`).
#[derive(Clone, Debug)]
pub struct EditorState {
    pub template: TemplateWithBody,
    /// Its owner, with edit access to Tasks.
    pub can_edit: bool,
    pub draft: TemplateBody,
    pub name: TextEdit,
    fields: HashMap<Line, TextEdit>,
}

impl EditorState {
    pub fn new(template: TemplateWithBody, can_edit: bool) -> Self {
        let mut e = Self {
            draft: template.body.clone(),
            name: TextEdit::new(template.template.name.clone()),
            template,
            can_edit,
            fields: HashMap::new(),
        };
        e.refill();
        e
    }

    /// A freshly read (or freshly saved) template replaces the draft.
    pub fn set_template(&mut self, template: TemplateWithBody, can_edit: bool) {
        *self = Self::new(template, can_edit);
    }

    /// The fields made again from the draft (positions moved).
    fn refill(&mut self) {
        self.fields.clear();
        for (i, n) in self.draft.sections().into_iter().enumerate() {
            self.fields.insert(Line::Section(i), TextEdit::new(n));
        }
        for t in self.draft.tasks() {
            self.fields
                .insert(Line::Task(t.index), TextEdit::new(t.title));
        }
    }

    pub fn field(&self, line: Line) -> Option<&TextEdit> {
        self.fields.get(&line)
    }

    /// The lens the drawing binds a line's text field with.
    pub fn field_mut(&mut self, line: Line) -> Option<&mut TextEdit> {
        self.fields.get_mut(&line)
    }

    /// A line's field changed (or committed): its text goes into the draft.
    pub fn line_edited(&mut self, line: Line) {
        if !self.can_edit {
            return;
        }
        let Some(v) = self.fields.get(&line).map(|f| f.text.clone()) else {
            return;
        };
        match line {
            Line::Section(i) => self.draft.rename_section(i, &v),
            Line::Task(i) => self.draft.set_task_title(i, &v),
        }
    }

    /// Sets a line's text and takes it into the draft (typing, in one step).
    pub fn set_line(&mut self, line: Line, text: &str) {
        if let Some(f) = self.fields.get_mut(&line) {
            f.replace_text(text);
        }
        self.line_edited(line);
    }

    fn name_value(&self) -> String {
        self.name.text.trim().to_string()
    }

    /// Something differs from what was read: "Not saved yet", Save on, Use… off.
    pub fn dirty(&self) -> bool {
        self.name_value() != self.template.template.name || self.draft != self.template.body
    }

    fn edit(&mut self, f: impl FnOnce(&mut TemplateBody)) {
        if self.can_edit {
            f(&mut self.draft);
            self.refill();
        }
    }

    /// "Add a section" (project templates).
    pub fn add_section(&mut self) {
        self.edit(|b| b.add_section("New section"));
    }

    /// "Add a task" (top level) or, on a task template, "Add a subtask" (under its task).
    pub fn add_task(&mut self) {
        let parent = (!self.is_project()).then_some(0);
        self.edit(|b| {
            b.add_task("", parent);
        });
    }

    /// A task's ×.
    pub fn remove_task(&mut self, index: usize) {
        if self.removable(index) {
            self.edit(|b| b.remove_task(index));
        }
    }

    fn removable(&self, index: usize) -> bool {
        !(self.draft.kind() == TemplateKind::Task && index == 0)
    }

    pub fn is_project(&self) -> bool {
        self.draft.kind() == TemplateKind::Project
    }

    /// Save: only what changed; blank tasks are left out.
    pub fn save(&mut self, out: &mut Out) {
        if !self.can_edit || !self.dirty() {
            return;
        }
        let cleaned = self.draft.without_blank_tasks();
        let name = self.name_value();
        let t = &self.template;
        let patch = TemplatePatch {
            name: (!name.is_empty() && name != t.template.name).then_some(name),
            body: (cleaned != t.body).then(|| cleaned.clone()),
            ..TemplatePatch::default()
        };
        out.push(TasksIntent::Template(TemplateIntent::Save {
            id: t.template.id.clone(),
            kind: t.template.kind,
            patch,
        }));
        self.draft = cleaned;
        self.refill();
    }

    /// The intent of "Use…" (off while there are unsaved changes).
    pub fn use_intent(&self) -> Option<(String, TemplateKind)> {
        (!self.dirty()).then(|| {
            (
                self.template.template.id.clone(),
                self.template.template.kind,
            )
        })
    }

    /// "Project · Only you · Dates are days from the start".
    pub fn what_line(&self) -> String {
        let t = &self.template.template;
        format!(
            "{}{} · Dates are days from {}",
            if t.kind == TemplateKind::Task {
                "Task"
            } else {
                "Project"
            },
            if t.shared {
                " · Shared with the workspace"
            } else {
                " · Only you"
            },
            if self.draft.anchor() == "due" {
                "the due date"
            } else {
                "the start"
            },
        )
    }

    /// The tasks block's header and its add button's label.
    pub fn tasks_labels(&self) -> (&'static str, &'static str) {
        if self.is_project() {
            ("Tasks", "Add a task")
        } else {
            ("Subtasks", "Add a subtask")
        }
    }

    /// The sections, in order (project templates).
    pub fn section_count(&self) -> usize {
        self.draft.sections().len()
    }

    /// The task lines in outline order, with their depth.
    pub fn outline(&self) -> Vec<OutlineRow> {
        self.draft
            .outline()
            .into_iter()
            .map(|(line, depth)| OutlineRow {
                index: line.index,
                depth,
                placeholder: if depth == 0 {
                    "Task title"
                } else {
                    "Subtask title"
                },
                removable: self.removable(line.index),
            })
            .collect()
    }

    pub fn task_count(&self) -> usize {
        self.draft.tasks().len()
    }
}

/// Under the name.
pub const EDITOR_NOTE: &str = "Editing a template never changes what was made from it.";
/// The editor with nothing to show.
pub const EDITOR_MISSING: (&str, &str) = (
    "Template not found",
    "It was deleted, or it's no longer shared.",
);
