//! Quick add (`capture/task-capture.tsx` in the capture shell, `capture-shell.tsx`; old
//! `quick_add.rs`): the dialog the List's C, ⌘N, "New" and the bottom bar's + open. The type and
//! where it goes, a title, a description, subtasks, the pills (assignee, due, tags, priority, more)
//! and Create / Create more. The pills edit a draft task that only becomes real on Create
//! (`TaskEdit::CreateFull`); their menus are in `pills.rs`.
//!
//! Keys (the old capture-phase key handler, now each field's ⏎ handler in the drawing):
//! ⏎ in the title or description creates (`enter`), ⌘⏎ creates more (`submit(true, ..)`), ⇧⏎ is a
//! new line; ⏎ on a subtask starts the next one (`enter_subtask`); Esc closes (`CaptureState::close`).

use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_contracts::vocab::PriorityLevel;
use moduo_tasks_core::capture_parser::{parse_capture, remove_span, CaptureParseOptions};
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_store::store::Snapshot;
use moduo_ui::rune::TextEdit;

use super::words_into;
use crate::edit::TaskEdit;
use crate::intent::TasksIntent;
use crate::ui::{Ctx, Out};

/// The id the draft carries while it is only a draft.
pub const DRAFT: &str = "quick-add-draft";

/// Element keys of the dialog's fields (focus moves to them).
pub const TITLE_KEY: &str = "quick-add/title";
pub const DESCRIPTION_KEY: &str = "quick-add/description";

/// The element key of the n-th subtask's field.
pub fn subtask_key(n: usize) -> String {
    format!("quick-add/subtask/{n}")
}

/// Where a capture into `place` lands: that project, else my Inbox, else any Inbox.
pub fn bucket_for(s: &Snapshot, place: &str) -> String {
    s.buckets
        .iter()
        .find(|b| b.id == place && b.deleted_at.is_none())
        .or_else(|| {
            s.buckets
                .iter()
                .find(|b| b.is_system && b.owner_id == s.user_id)
        })
        .or_else(|| s.buckets.iter().find(|b| b.is_system))
        .map(|b| b.id.clone())
        .unwrap_or_default()
}

/// The priority pill's value.
pub fn priority_label(p: Option<PriorityLevel>) -> Option<&'static str> {
    match p? {
        PriorityLevel::Low => Some("Low"),
        PriorityLevel::Medium => Some("Medium"),
        PriorityLevel::High => Some("High"),
    }
}

/// The priority mark's bars (0: none).
pub fn priority_bars(p: Option<PriorityLevel>) -> u8 {
    match p {
        Some(PriorityLevel::Low) => 1,
        Some(PriorityLevel::Medium) => 2,
        Some(_) => 3,
        None => 0,
    }
}

/// A fresh draft for a project: yours unless you pick someone else (`assigneeId` undefined: me).
fn draft_in(bucket_id: String, ctx: &Ctx) -> Task {
    Task {
        id: DRAFT.into(),
        bucket_id,
        assignee_id: Some(ctx.snapshot.user_id.clone()),
        ..Task::default()
    }
}

/// The open dialog (the old `QuickAdd` entity).
#[derive(Clone)]
pub struct QuickAdd {
    /// The draft the pills edit.
    pub draft: Arc<Task>,
    /// The tags picked, by id.
    pub tags: Vec<String>,
    pub title: TextEdit,
    pub description: TextEdit,
    pub subtasks: Vec<TextEdit>,
}

impl QuickAdd {
    /// Quick add for the place being looked at: its project when it is one, else my Inbox.
    pub fn new(place: &str, ctx: &Ctx) -> Self {
        Self {
            draft: Arc::new(draft_in(bucket_for(&ctx.snapshot, place), ctx)),
            tags: Vec::new(),
            title: TextEdit::default(),
            description: TextEdit::default(),
            subtasks: Vec::new(),
        }
    }

    /// The title's words, trimmed.
    pub fn title_text(&self) -> String {
        self.title.text.trim().to_string()
    }

    /// Create and Create more are on only with a title.
    pub fn can_create(&self) -> bool {
        !self.title_text().is_empty()
    }

    /// A pill's pick, on the draft.
    pub fn apply(&mut self, edit: &TaskEdit) {
        match edit {
            TaskEdit::Patch { change, .. } => self.draft = Arc::new(change.apply_to(&self.draft)),
            TaskEdit::ToggleTag { tag_id, .. } => {
                if let Some(i) = self.tags.iter().position(|t| t == tag_id) {
                    self.tags.remove(i);
                } else {
                    self.tags.push(tag_id.clone());
                }
            }
            _ => {}
        }
    }

    /// The create, built from the draft: the title, then everything the pills and fields set.
    pub fn create_edit(&self, ctx: &Ctx) -> Option<TaskEdit> {
        let title = self.title_text();
        if title.is_empty() {
            return None;
        }
        let d = &self.draft;
        let description = self.description.text.trim().to_string();
        let mut change = TaskChange {
            description: (!description.is_empty()).then_some(description),
            assignee_id: Some(d.assignee_id.clone()),
            due_date: d.due_on.is_some().then(|| d.due_date.clone()),
            due_on: d.due_on.clone().map(Some),
            due_time: d.due_time.clone().map(Some),
            scheduled_at: d.scheduled_at.clone().map(Some),
            estimate_minutes: d.estimate_minutes.flatten().map(Some),
            energy_level: d.energy_level.map(Some),
            priority: d.priority.map(Some),
            section_id: d.section_id.clone().flatten().map(Some),
            ..TaskChange::default()
        };
        let title = words_into(&title, &mut change, &ctx.clock.now);
        let subtasks = self
            .subtasks
            .iter()
            .map(|f| f.text.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        Some(TaskEdit::CreateFull {
            title,
            place: d.bucket_id.clone(),
            change,
            tag_ids: self.tags.clone(),
            subtasks,
        })
    }

    /// Create more: keep the destination, empty the rest; the title takes the keyboard.
    fn reset(&mut self, ctx: &Ctx, out: &mut Out) {
        let keep = self.draft.bucket_id.clone();
        self.draft = Arc::new(draft_in(keep, ctx));
        self.tags.clear();
        self.subtasks.clear();
        self.title = TextEdit::default();
        self.description = TextEdit::default();
        out.focus(TITLE_KEY);
    }

    /// Create (`more`: false; the caller closes) or Create more (keeps the dialog). Answers
    /// whether it created.
    pub fn submit(&mut self, more: bool, ctx: &Ctx, out: &mut Out) -> bool {
        if !*ctx.can_edit {
            return false;
        }
        let Some(edit) = self.create_edit(ctx) else {
            return false;
        };
        out.push(TasksIntent::Edit(edit));
        if more {
            self.reset(ctx, out);
        }
        true
    }

    /// The recognised parts of the title's words (NT-28): what each pill shows and the span its ×
    /// gives back.
    pub fn word_pills(&self, ctx: &Ctx) -> Vec<(String, (usize, usize))> {
        let text = self.title.text.clone();
        let parsed = parse_capture(&text, &ctx.clock.now, &CaptureParseOptions::default());
        parsed
            .parts
            .iter()
            .filter_map(|p| Some((text.get(p.span.0..p.span.1)?.to_string(), p.span)))
            .collect()
    }

    /// A word pill's ×: its words leave the title, the rest stay.
    pub fn remove_words(&mut self, span: (usize, usize), out: &mut Out) {
        let next = remove_span(&self.title.text, span);
        self.title = TextEdit::new(next);
        out.focus(TITLE_KEY);
    }

    /// "Add subtasks", or ⏎ on the last subtask: a new subtask field takes the keyboard.
    pub fn add_subtask(&mut self, out: &mut Out) {
        out.focus(subtask_key(self.subtasks.len()));
        self.subtasks.push(TextEdit::default());
    }

    /// ⏎ on subtask `at`: an empty one goes back to the title; else the next field (a new one
    /// after the last).
    pub fn enter_subtask(&mut self, at: usize, out: &mut Out) {
        let Some(field) = self.subtasks.get(at) else {
            return;
        };
        if field.text.trim().is_empty() {
            out.focus(TITLE_KEY);
        } else if at + 1 == self.subtasks.len() {
            self.add_subtask(out);
        } else {
            out.focus(subtask_key(at + 1));
        }
    }

    /// The destination's name, and whether it is the Inbox (its icon leads).
    pub fn destination(&self, ctx: &Ctx) -> (String, bool) {
        let b = ctx
            .snapshot
            .buckets
            .iter()
            .find(|b| b.id == self.draft.bucket_id);
        match b {
            Some(b) if !b.is_system => (b.name.clone(), false),
            _ => ("Inbox".into(), true),
        }
    }

    /// The Assign pill's value: "You", a person's name, "Someone"; None when unassigned.
    pub fn assign_value(&self, ctx: &Ctx) -> Option<String> {
        let uid = self.draft.assignee_id.as_deref()?;
        Some(if uid == ctx.snapshot.user_id {
            "You".to_string()
        } else {
            ctx.people
                .get(uid)
                .cloned()
                .unwrap_or_else(|| "Someone".into())
        })
    }

    /// The Tags pill's value: two names, then "+n".
    pub fn tags_value(&self, ctx: &Ctx) -> Option<String> {
        let names: Vec<String> = self
            .tags
            .iter()
            .filter_map(|id| {
                ctx.snapshot
                    .tags
                    .iter()
                    .find(|t| t.id == *id)
                    .map(|t| t.name.clone())
            })
            .collect();
        (!names.is_empty()).then(|| {
            let mut v = names.iter().take(2).cloned().collect::<Vec<_>>().join(", ");
            if names.len() > 2 {
                v.push_str(&format!(" +{}", names.len() - 2));
            }
            v
        })
    }
}
