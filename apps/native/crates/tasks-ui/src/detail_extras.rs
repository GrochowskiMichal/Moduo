//! The detail pane's repeat editor and relations sections (NT-52): the Repeat row opens the editor
//! (NT-42), the Waiting, Blocked by, Blocks and Linked sections (NT-43) sit under the subtasks, and
//! each intent becomes a `TaskEdit` for the owner to run.
//!
//! The traps: the editor writes only the rule (the server computes the next occurrence); "this one
//! or the series" is per occurrence, so the series moves the task's own due day.

use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_tasks_core::recurrence::RecurrenceRule;
use moduo_tasks_core::repeat_history::TaskCycle;
use moduo_tasks_store::store::Snapshot;
use moduo_ui::gpui::{prelude::*, AnyElement, Context, Entity};
use moduo_ui::primitives::Button;

use super::TaskDetail;
use crate::edit::TaskEdit;
use crate::relations::{RelationIntent, RelationsPanel};
use crate::repeat_editor::{MoveScope, RepeatEditor, RepeatIntent};
use crate::words::Clock;

/// The editor and the panel, each for the task it was made for.
#[derive(Default)]
pub(super) struct Extras {
    repeat: Option<(String, Entity<RepeatEditor>)>,
    relations: Option<(String, Entity<RelationsPanel>)>,
    /// The repeat's cycles, by task (`tasks_op_history`).
    history: Option<(String, Vec<TaskCycle>)>,
}

/// A repeat intent as the edit the owner runs.
pub fn repeat_edit(intent: RepeatIntent, clock: &Clock) -> TaskEdit {
    match intent {
        RepeatIntent::Set { task_id, rule } => TaskEdit::SetRepeat { id: task_id, rule },
        RepeatIntent::MoveOccurrence {
            task_id,
            day,
            scope: MoveScope::ThisOne,
        } => TaskEdit::MoveOccurrence {
            id: task_id,
            due_on: day,
        },
        RepeatIntent::MoveOccurrence {
            task_id,
            day,
            scope: MoveScope::Series,
        } => match day.parse() {
            Ok(d) => TaskEdit::Patch {
                id: task_id,
                change: crate::date_pickers::due_change(d, clock),
            },
            Err(_) => TaskEdit::Patch {
                id: task_id,
                change: Default::default(),
            },
        },
    }
}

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

impl TaskDetail {
    /// Open the repeat editor for the open task.
    pub fn open_repeat(&mut self, cx: &mut Context<Self>) {
        let Some(t) = self.task().cloned() else {
            return;
        };
        self.repeat_editor(&t, cx);
        cx.notify();
    }

    /// An occurrence of the open task was dropped on `day`: ask "this one or the series".
    pub fn ask_move(&mut self, day: String, cx: &mut Context<Self>) {
        let Some(t) = self.task().cloned() else {
            return;
        };
        let editor = self.repeat_editor(&t, cx);
        editor.update(cx, |e, cx| e.ask_move(day, cx));
        cx.notify();
    }

    /// A task dropped on the pane: linked to the open task once.
    pub fn drop_task(&mut self, other_id: String, cx: &mut Context<Self>) {
        let Some(t) = self.task().cloned() else {
            return;
        };
        let panel = self.relations_panel(&t, cx);
        panel.update(cx, |p, cx| p.drop_task(other_id, cx));
    }

    /// The task's cycles, for its repeat editor.
    pub fn set_history(&mut self, task_id: &str, history: Vec<TaskCycle>, cx: &mut Context<Self>) {
        if let Some((id, editor)) = &self.extras.repeat {
            if id == task_id {
                let me = Some(self.snapshot.user_id.clone());
                let h = history.clone();
                editor.update(cx, |e, cx| e.set_history(h, me, cx));
            }
        }
        self.extras.history = Some((task_id.to_string(), history));
    }

    /// A new snapshot reaches the relations panel.
    pub(super) fn extras_snapshot(&mut self, cx: &mut Context<Self>) {
        if let Some((_, panel)) = &self.extras.relations {
            let snap = self.snapshot.clone();
            panel.update(cx, |p, cx| p.set_snapshot(snap, Vec::new(), cx));
        }
    }

    fn repeat_editor(&mut self, t: &Task, cx: &mut Context<Self>) -> Entity<RepeatEditor> {
        if let Some((id, e)) = &self.extras.repeat {
            if *id == t.id {
                return e.clone();
            }
        }
        let rule = t.recurrence.as_ref().and_then(RecurrenceRule::from_value);
        let anchor = t
            .due_date
            .as_deref()
            .or(t.scheduled_at.as_deref())
            .and_then(|s| s.parse().ok());
        let (id, clock, edits) = (t.id.clone(), self.clock.clone(), self.edits(cx));
        let history = self
            .extras
            .history
            .as_ref()
            .filter(|(h, _)| *h == t.id)
            .map(|(_, h)| h.clone());
        let me = Some(self.snapshot.user_id.clone());
        let editor = cx.new(|cx| {
            let mut e = RepeatEditor::new(id.clone(), rule, anchor, clock.clone());
            e.on_intent(move |i, w, cx| edits(repeat_edit(i, &clock), w, cx));
            if let Some(h) = history {
                e.set_history(h, me, cx);
            }
            e
        });
        self.extras.repeat = Some((id, editor.clone()));
        editor
    }

    fn relations_panel(&mut self, t: &Task, cx: &mut Context<Self>) -> Entity<RelationsPanel> {
        if let Some((id, p)) = &self.extras.relations {
            if *id == t.id {
                return p.clone();
            }
        }
        let (id, snap, edits) = (t.id.clone(), self.snapshot.clone(), self.edits(cx));
        let panel = cx.new(|_| {
            let mut p = RelationsPanel::new(id.clone(), Arc::<Snapshot>::clone(&snap), Vec::new());
            p.on_intent(move |i, w, cx| edits(relation_edit(i), w, cx));
            p
        });
        self.extras.relations = Some((id, panel.clone()));
        panel
    }

    /// The Repeat row's value: opens the editor; the editor shows under it once open.
    pub(super) fn repeat_value(
        &mut self,
        t: &Task,
        editable: bool,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let shown = match t.recurrence.as_ref().and_then(RecurrenceRule::from_value) {
            Some(r) => r.rrule.clone(),
            None => "Set".into(),
        };
        let open = self
            .extras
            .repeat
            .as_ref()
            .filter(|(id, _)| *id == t.id)
            .map(|(_, e)| e.clone());
        let me = cx.entity().downgrade();
        let button =
            Button::new("detail-repeat", format!("Repeat: {shown}")).on_click(move |_, cx| {
                me.update(cx, |d, cx| d.open_repeat(cx)).ok();
            });
        let mut col = moduo_ui::gpui::div().flex().flex_col().w_full();
        col = if editable {
            col.child(button)
        } else {
            col.child(shown)
        };
        col.children(open.filter(|_| editable))
            .on_mouse_down(moduo_ui::gpui::MouseButton::Left, |_, _, cx| {
                cx.stop_propagation()
            })
            .into_any_element()
    }

    /// Waiting, Blocked by, Blocks and Linked.
    pub(super) fn relations_section(&mut self, t: &Task, cx: &mut Context<Self>) -> AnyElement {
        // Its own fields keep their focus: the pane's press-to-focus stops at the panel.
        moduo_ui::gpui::div()
            .w_full()
            .on_mouse_down(moduo_ui::gpui::MouseButton::Left, |_, _, cx| {
                cx.stop_propagation()
            })
            .child(self.relations_panel(t, cx))
            .into_any_element()
    }
}
