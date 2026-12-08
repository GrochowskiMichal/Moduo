//! The pane's Subtasks (`task-detail-collections.tsx` `SubtasksSection`, NT-24): "Subtasks d/t",
//! each subtask with its check, its title and a menu that moves it among its siblings (⌥⇧↑/↓'s
//! job until the drag layer, NT-32), and the line that adds one (old `detail_subtasks.rs`).

use moduo_contracts::model::Task;
use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_core::statuses::StatusTarget;
use moduo_tasks_core::subtask_order::subtask_position_at;
use moduo_tasks_core::subtasks::subtask_progress;
use moduo_tasks_store::store::Snapshot;
use moduo_ui::rune::TextEdit;

use super::DetailState;
use crate::choices::{Choice, Choices};
use crate::edit::TaskEdit;
use crate::intent::TasksIntent;
use crate::pickers::tag_from_name;
use crate::ui::{Ctx, Out};
use crate::words::format_short_date;

/// The element key the add line takes focus by.
pub const FIELD_KEY: &str = "detail/subtask-field";
/// The element key "Add tag" takes focus by.
pub const TAG_KEY: &str = "detail/tag-field";

/// The task's subtasks, in their order.
pub fn subtasks_of(t: &Task, s: &Snapshot) -> Vec<Task> {
    let mut v: Vec<Task> = s
        .tasks
        .iter()
        .filter(|x| x.parent_id.as_deref() == Some(t.id.as_str()))
        .cloned()
        .collect();
    v.sort_by(|a, b| a.position.cmp(&b.position));
    v
}

/// One subtask's row: check · title · its due · its assignee when it isn't the parent's.
#[derive(Clone, Debug, PartialEq)]
pub struct SubtaskRow {
    pub id: String,
    pub title: String,
    pub done: bool,
    /// Done or Won't do: muted, struck through.
    pub closed: bool,
    pub due: Option<String>,
    /// The face: (id, name), the name empty for one nobody knows.
    pub face: Option<(String, String)>,
}

/// The section: its label ("Subtasks 1/2"), its count, its rows.
#[derive(Clone, Debug, PartialEq)]
pub struct SubtasksFacts {
    pub label: String,
    pub count: Option<String>,
    pub rows: Vec<SubtaskRow>,
}

/// The section, or nothing for a viewer when there are no subtasks.
pub fn subtasks_facts(t: &Task, ctx: &Ctx) -> Option<SubtasksFacts> {
    let subs = subtasks_of(t, &ctx.snapshot);
    if subs.is_empty() && !*ctx.can_edit {
        return None;
    }
    let p = subtask_progress(&subs);
    let count = (p.total > 0).then(|| format!("{}/{}", p.done, p.total));
    Some(SubtasksFacts {
        label: count
            .as_ref()
            .map_or("Subtasks".into(), |c| format!("Subtasks {c}")),
        count,
        rows: subs
            .iter()
            .map(|sub| SubtaskRow {
                id: sub.id.clone(),
                title: super::props::untitled(&sub.title),
                done: sub.status == TaskStatus::Done,
                closed: matches!(
                    sub.category(),
                    TaskStatusCategory::Done | TaskStatusCategory::WontDo
                ),
                due: sub
                    .due_date
                    .as_deref()
                    .map(|d| format_short_date(d, &ctx.clock)),
                face: sub
                    .assignee_id
                    .as_ref()
                    .filter(|a| Some(*a) != t.assignee_id.as_ref())
                    .map(|uid| {
                        let name = ctx.people.get(uid).cloned().unwrap_or_default();
                        (uid.clone(), name)
                    }),
            })
            .collect(),
    })
}

/// A subtask's menu: Move up, Move down (each only where it can go).
pub fn move_menu(parent: &Task, sub_id: &str, s: &Snapshot) -> Choices {
    let subs = subtasks_of(parent, s);
    let Some(i) = subs.iter().position(|x| x.id == sub_id) else {
        return Choices::default();
    };
    let mut all: Vec<Task> = s.tasks.iter().cloned().collect();
    all.sort_by(|a, b| a.position.cmp(&b.position));
    let ids: Vec<&str> = subs.iter().map(|x| x.id.as_str()).collect();
    let item = |key: &str, label: &str, to: i64| {
        let position = subtask_position_at(&all, &ids, sub_id, to)?;
        Some(
            Choice::action(format!("subtask-{sub_id}-{key}"), label).edit(TaskEdit::Patch {
                id: sub_id.into(),
                change: TaskChange {
                    position: Some(position),
                    ..Default::default()
                },
            }),
        )
    };
    let n = i as i64;
    Choices::new(
        [
            item("up", "Move up", n - 1),
            item("down", "Move down", n + 1),
        ]
        .into_iter()
        .flatten()
        .collect(),
    )
}

impl DetailState {
    /// The open task's subtasks section.
    pub fn subtasks(&self, ctx: &Ctx) -> Option<SubtasksFacts> {
        let t = self.task_id.as_deref().and_then(|id| ctx.task(id))?;
        subtasks_facts(t, ctx)
    }

    /// The header's "+": the add line shows, focused.
    pub fn start_subtask(&mut self, ctx: &Ctx, out: &mut Out) {
        if *ctx.can_edit && self.task_id.is_some() {
            self.subtask_adding = true;
            out.focus(FIELD_KEY);
        }
    }

    /// ⏎ in the add line: a new subtask under the open task; the line empties and stays.
    pub fn commit_subtask(&mut self, ctx: &Ctx, out: &mut Out) {
        let title = self.subtask_draft.text.trim().to_string();
        self.subtask_draft = TextEdit::new("");
        if let (false, true, Some(parent)) = (title.is_empty(), *ctx.can_edit, self.task_id.clone())
        {
            out.push(TasksIntent::Edit(TaskEdit::AddSubtask { parent, title }));
        }
    }

    /// Esc in the add line: it closes.
    pub fn cancel_subtask(&mut self) {
        self.subtask_adding = false;
        self.subtask_draft = TextEdit::new("");
    }

    /// A subtask's check: done goes back to To do, anything else to Done.
    pub fn toggle_subtask(&mut self, sub_id: &str, ctx: &Ctx, out: &mut Out) {
        let Some(sub) = ctx.task(sub_id) else { return };
        if !*ctx.can_edit {
            return;
        }
        let target = if sub.status == TaskStatus::Done {
            TaskStatusCategory::Todo
        } else {
            TaskStatusCategory::Done
        };
        out.push(TasksIntent::Edit(TaskEdit::Status {
            id: sub.id.clone(),
            target: StatusTarget::Category(target),
        }));
    }

    /// ⏎ in "Add tag": the typed name attaches that tag (any case) or makes it; the box empties.
    pub fn commit_tag(&mut self, ctx: &Ctx, out: &mut Out) {
        let name = std::mem::replace(&mut self.tag_draft, TextEdit::new(""))
            .text
            .clone();
        let Some(t) = self.task_id.as_deref().and_then(|id| ctx.task(id)) else {
            return;
        };
        if !*ctx.can_edit {
            return;
        }
        if let Some(edit) = tag_from_name(t, &ctx.snapshot, &name) {
            out.push(TasksIntent::Edit(edit));
        }
    }

    /// A tag chip's ×: detached.
    pub fn remove_tag(&mut self, tag_id: &str, ctx: &Ctx, out: &mut Out) {
        if let (true, Some(id)) = (*ctx.can_edit, self.task_id.clone()) {
            out.push(TasksIntent::Edit(TaskEdit::ToggleTag {
                id,
                tag_id: tag_id.into(),
            }));
        }
    }
}
