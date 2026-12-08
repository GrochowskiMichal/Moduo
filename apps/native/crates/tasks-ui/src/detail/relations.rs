//! The pane's Waiting, Blocked by, Blocks and Linked sections (NT-43;
//! `task-detail-collections.tsx`): waiting marks are added and removed, a blocker is picked (a
//! cycle is refused before anything is written), and a task dropped on the pane is linked once.
//! Each ask goes out as the `TaskEdit` the app runs (`relation_edit`), as the old pane did.
//!
//! The traps: links are the spine's, so this lists them read-only and asks for a task-to-task link
//! only; "already linked" is checked before asking (`.claude/rules/ui-drag.md`) (old `relations.rs`).

use moduo_tasks_core::subtasks::would_create_cycle;
use moduo_ui::rune::TextEdit;

use crate::edit::TaskEdit;
use crate::intent::{RelationIntent, TasksIntent};
use crate::ui::{Ctx, Out};

/// The words a refused blocker shows.
pub const CYCLE: &str = "That would create a cycle — these tasks already depend on each other.";

/// The element key the waiting field takes focus by.
pub const WAITING_KEY: &str = "detail/relations-waiting-input";

/// A relations intent as the edit the owner runs.
pub fn relation_edit(intent: RelationIntent) -> TaskEdit {
    match intent {
        RelationIntent::AddWaiting { task_id, label } => {
            TaskEdit::AddWaiting { id: task_id, label }
        }
        RelationIntent::RemoveWaiting { id } => TaskEdit::RemoveWaiting { entry_id: id },
        RelationIntent::AddBlocker {
            task_id,
            blocker_id,
        } => TaskEdit::AddBlocker {
            id: task_id,
            blocker_id,
        },
        RelationIntent::RemoveBlocker {
            task_id,
            blocker_id,
        } => TaskEdit::RemoveBlocker {
            id: task_id,
            blocker_id,
        },
        RelationIntent::Link { task_id, other_id } => TaskEdit::Link {
            id: task_id,
            other_id,
        },
    }
}

/// The sections' own state, for one task.
#[derive(Default)]
pub struct RelationsState {
    pub task_id: String,
    /// The task's links (the spine's), plus the ones asked for here.
    pub links: Vec<String>,
    /// Blocked by's "+": the tasks it can pick, listed.
    pub picking: bool,
    /// Linked's "+": the tasks it can link, listed.
    pub link_picking: bool,
    pub error: Option<String>,
    /// "Waiting on…" while adding.
    pub adding: Option<TextEdit>,
}

/// One line of a section: its element id, its words, and the ask its × sends (None: no ×).
#[derive(Clone, Debug, PartialEq)]
pub struct RelationLine {
    pub id: String,
    pub text: String,
    pub remove: Option<RelationIntent>,
}

/// The four sections as drawn.
#[derive(Clone, Debug, PartialEq)]
pub struct RelationsFacts {
    /// Shown only with marks or while adding (React reveals it from the properties).
    pub waiting_shown: bool,
    pub waiting: Vec<RelationLine>,
    pub blocked_by: Vec<RelationLine>,
    /// The picker's candidates (`relations-blocker-pick-<id>`, title).
    pub blocker_picks: Vec<(String, String)>,
    pub blocks: Vec<RelationLine>,
    pub linked: Vec<RelationLine>,
    pub link_picks: Vec<(String, String)>,
}

fn emit(intent: RelationIntent, out: &mut Out) {
    out.push(TasksIntent::Edit(relation_edit(intent)));
}

impl RelationsState {
    fn title(&self, id: &str, ctx: &Ctx) -> String {
        ctx.snapshot
            .tasks
            .iter()
            .find(|t| t.id == id)
            .map_or_else(|| "Untitled".into(), |t| super::props::untitled(&t.title))
    }

    /// The sections' facts.
    pub fn facts(&self, ctx: &Ctx) -> RelationsFacts {
        let s = &ctx.snapshot;
        let tid = self.task_id.as_str();
        let waiting: Vec<RelationLine> = s
            .waiting
            .iter()
            .filter(|w| w.task_id == tid)
            .map(|w| RelationLine {
                id: format!("relations-waiting-{}", w.id),
                text: w
                    .label
                    .clone()
                    .or(w.reference.clone())
                    .unwrap_or_else(|| "Someone".into()),
                remove: Some(RelationIntent::RemoveWaiting { id: w.id.clone() }),
            })
            .collect();
        let blockers: Vec<String> = s
            .relations
            .iter()
            .filter(|r| r.blocked_task_id == tid)
            .map(|r| r.blocker_task_id.clone())
            .collect();
        let blocks = s
            .relations
            .iter()
            .filter(|r| r.blocker_task_id == tid)
            .map(|r| RelationLine {
                id: format!("relations-blocks-{}", r.blocked_task_id),
                text: self.title(&r.blocked_task_id, ctx),
                remove: None,
            })
            .collect();
        let picks = |on: bool, skip: &[String]| -> Vec<(String, String)> {
            if !on {
                return Vec::new();
            }
            s.tasks
                .iter()
                .filter(|t| t.id != tid && t.deleted_at.is_none() && !skip.contains(&t.id))
                .map(|t| (t.id.clone(), self.title(&t.id, ctx)))
                .collect()
        };
        RelationsFacts {
            waiting_shown: !waiting.is_empty() || self.adding.is_some(),
            waiting,
            blocked_by: blockers
                .iter()
                .map(|b| RelationLine {
                    id: format!("relations-blocked-by-{b}"),
                    text: self.title(b, ctx),
                    remove: Some(RelationIntent::RemoveBlocker {
                        task_id: tid.into(),
                        blocker_id: b.clone(),
                    }),
                })
                .collect(),
            blocker_picks: picks(self.picking, &blockers),
            blocks,
            linked: self
                .links
                .iter()
                .map(|l| RelationLine {
                    id: format!("relations-linked-{l}"),
                    text: self.title(l, ctx),
                    remove: None,
                })
                .collect(),
            link_picks: picks(self.link_picking, &self.links),
        }
    }

    /// A task dropped on the pane (or picked under Linked): linked once, never to itself.
    pub fn drop_task(&mut self, other_id: String, ctx: &Ctx, out: &mut Out) {
        self.link_picking = false;
        if !*ctx.can_edit || other_id == self.task_id || self.links.contains(&other_id) {
            return;
        }
        self.links.push(other_id.clone());
        emit(
            RelationIntent::Link {
                task_id: self.task_id.clone(),
                other_id,
            },
            out,
        );
    }

    /// Blocked by's "+".
    pub fn toggle_picking(&mut self) {
        self.picking = !self.picking;
    }

    /// Linked's "+".
    pub fn toggle_link_picking(&mut self) {
        self.link_picking = !self.link_picking;
    }

    /// A blocker picked: refused with the cycle's words when it would close a loop.
    pub fn pick_blocker(&mut self, blocker: String, ctx: &Ctx, out: &mut Out) {
        self.picking = false;
        if !*ctx.can_edit {
            return;
        }
        let edges: Vec<(String, String)> = ctx
            .snapshot
            .relations
            .iter()
            .map(|r| (r.blocker_task_id.clone(), r.blocked_task_id.clone()))
            .collect();
        if would_create_cycle(&blocker, &self.task_id, &edges) {
            self.error = Some(CYCLE.into());
        } else {
            self.error = None;
            emit(
                RelationIntent::AddBlocker {
                    task_id: self.task_id.clone(),
                    blocker_id: blocker,
                },
                out,
            );
        }
    }

    /// Waiting's "+": its field, focused.
    pub fn start_waiting(&mut self, out: &mut Out) {
        self.adding = Some(TextEdit::new(""));
        out.focus(WAITING_KEY);
    }

    /// ⏎ in the waiting field: the mark is added (when not empty); the field closes.
    pub fn commit_waiting(&mut self, ctx: &Ctx, out: &mut Out) {
        let Some(edit) = self.adding.take() else {
            return;
        };
        let label = edit.text.trim().to_string();
        if !label.is_empty() && *ctx.can_edit {
            emit(
                RelationIntent::AddWaiting {
                    task_id: self.task_id.clone(),
                    label,
                },
                out,
            );
        }
    }

    /// Esc in the waiting field.
    pub fn cancel_waiting(&mut self) {
        self.adding = None;
    }

    /// A line's ×.
    pub fn remove(&mut self, intent: RelationIntent, ctx: &Ctx, out: &mut Out) {
        if *ctx.can_edit {
            emit(intent, out);
        }
    }
}
