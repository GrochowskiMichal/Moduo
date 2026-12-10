//! The List's writes on one row (NT-17, NT-21 to NT-24; old `list_edits.rs`, `row_extras.rs`):
//! Space/x, ⌘⌫, the title edited in place, `>` / `<` nesting, the pickers a key or a press opens on
//! a row (⇧S status, b project, s schedule, d due) and a late row's fixes (`LateFixes`).

use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_core::statuses::StatusTarget;
use moduo_ui::rune::TextEdit;

use super::{ListState, Picker, LIST_KEY, TITLE_EDIT_KEY};
use crate::choices::{Choices, Pick};
use crate::edit::TaskEdit;
use crate::intent::{ListIntent, TasksIntent};
use crate::ui::{Ctx, Out};

/// A late row's fixes while selected: Move's choices, Won't do's edit, and whether Break down
/// shows (a subtask has none).
#[derive(Clone, Debug)]
pub struct LateFixes {
    pub move_choices: Choices,
    pub wont_do: TaskEdit,
    pub break_down: bool,
}

impl ListState {
    /// Space and x on the cursor's row: done, or open again.
    pub(crate) fn toggle_done(&mut self, ctx: &Ctx, out: &mut Out) {
        if let Some(id) = self.cursor_target(ctx) {
            self.intent(ListIntent::ToggleDone(id), ctx, out);
        }
    }

    /// ⌘⌫ ⌘⌦ on the cursor's row.
    pub(crate) fn delete(&mut self, ctx: &Ctx, out: &mut Out) {
        if let Some(id) = self.cursor_target(ctx) {
            self.intent(ListIntent::Delete(id), ctx, out);
        }
    }

    /// e on the cursor's row.
    pub(crate) fn edit_key(&mut self, ctx: &Ctx, out: &mut Out) {
        if let Some(id) = self.cursor_target(ctx) {
            self.start_edit(&id, ctx, out);
        }
    }

    /// Opens the title editor on a row (e, a double press, the menu's Rename): its draft holds
    /// the title, focus moves into it.
    pub fn start_edit(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        if !*ctx.can_edit {
            return;
        }
        let Some(title) = self.kept.get(id).map(|k| k.task.title.clone()) else {
            return;
        };
        if self.editing.as_ref().is_some_and(|(e, _)| e != id) {
            self.finish_edit(true, false, ctx, out);
        }
        let mut draft = TextEdit::new(title.clone());
        draft.set_selection(0, title.len());
        self.editing = Some((id.to_string(), draft));
        out.focus(TITLE_EDIT_KEY);
    }

    /// Ends the edit once: saves a trimmed, changed title when `commit`, and hands focus back to
    /// the List when `refocus` (Enter, Esc; not a blur to somewhere else).
    pub fn finish_edit(&mut self, commit: bool, refocus: bool, ctx: &Ctx, out: &mut Out) {
        let Some((id, draft)) = self.editing.take() else {
            return;
        };
        if commit {
            let next = draft.text.trim().to_string();
            let old = self.kept.get(&id).map(|k| k.task.title.clone());
            if !next.is_empty() && old.as_deref() != Some(next.as_str()) {
                self.intent(ListIntent::Rename { id, title: next }, ctx, out);
            }
        }
        if refocus {
            out.focus(LIST_KEY);
        }
    }

    /// `>`: nest the cursor's task under the top-level row above it (one level of subtasks).
    pub(crate) fn nest(&mut self, ctx: &Ctx, out: &mut Out) {
        let Some(id) = self.cursor_target(ctx) else {
            return;
        };
        if self.children.get(&id).is_some_and(|k| !k.is_empty()) {
            return;
        }
        let order = self.order();
        let Some(i) = order.iter().position(|x| *x == id) else {
            return;
        };
        let above = order[..i]
            .iter()
            .rev()
            .find(|x| {
                self.kept
                    .get(*x)
                    .is_some_and(|k| k.task.parent_id.is_none())
            })
            .cloned();
        if let Some(parent) = above {
            out.push(TasksIntent::Edit(TaskEdit::SetParent {
                id,
                parent: Some(parent),
            }));
        }
    }

    /// `<`: a subtask moves to the top level.
    pub(crate) fn unnest(&mut self, ctx: &Ctx, out: &mut Out) {
        let Some(id) = self.cursor_target(ctx) else {
            return;
        };
        if self
            .kept
            .get(&id)
            .is_some_and(|k| k.task.parent_id.is_some())
        {
            out.push(TasksIntent::Edit(TaskEdit::SetParent { id, parent: None }));
        }
    }

    /// A key's picker on the cursor's row.
    pub(crate) fn open_picker(&mut self, kind: Picker, ctx: &Ctx) {
        if let Some(id) = self.cursor_target(ctx) {
            self.picker = Some((kind, id));
        }
    }

    /// A picker on a given row, the cursor left where it is (the row menu's Status…, a right
    /// press on the glyph, a press on the date).
    pub fn open_picker_on(&mut self, kind: Picker, id: &str, ctx: &Ctx) {
        if !*ctx.can_edit || !self.kept.contains_key(id) {
            return;
        }
        self.picker = Some((kind, id.to_string()));
    }

    /// The picker is done (a pick landed, or it was dismissed).
    pub fn close_picker(&mut self) {
        self.picker = None;
    }

    /// The open picker's choices. Status, project and schedule close on a pick; the due day's
    /// panel takes several edits and closes on its own dismiss.
    pub fn picker_choices(&self, ctx: &Ctx) -> Option<Choices> {
        let (kind, id) = self.picker.as_ref()?;
        let task = &self.kept.get(id)?.task;
        let s = &ctx.snapshot;
        let mut choices = match kind {
            Picker::Status => crate::pickers::status_menu(task, s).width_steps(56.),
            Picker::Project => crate::pickers::project_menu(task, s),
            Picker::Schedule => crate::date_pickers::schedule_menu(task, &ctx.clock),
            Picker::Due => return Some(crate::date_pickers::due_menu(task, &ctx.clock)),
        };
        for c in &mut choices.items {
            if let Some(Pick::Out(intent)) = c.pick.clone() {
                c.pick = Some(Pick::ui(move |t| {
                    t.out.push(intent.clone());
                    t.list.close_picker();
                }));
            }
        }
        Some(choices)
    }

    /// A late row's fixes, while it is the cursor's (`LateFixes`): Move · Won't do · Break down.
    pub fn late_fixes(&self, id: &str, ctx: &Ctx) -> Option<LateFixes> {
        if ctx.cursor.as_deref() != Some(id) {
            return None;
        }
        let task = &self.kept.get(id)?.task;
        // The List's view asks on every pass: a day's read, so a minute doesn't draw the centre.
        let clock = ctx.day_clock();
        if !crate::date_pickers::is_late_row(task, clock) {
            return None;
        }
        Some(LateFixes {
            move_choices: crate::date_pickers::move_menu(task, clock),
            wont_do: TaskEdit::Status {
                id: id.to_string(),
                target: StatusTarget::Category(TaskStatusCategory::WontDo),
            },
            break_down: task.parent_id.is_none(),
        })
    }

    /// Break down: selects the row; its subtasks are added in the detail pane.
    pub fn break_down(&self, id: &str, out: &mut Out) {
        out.cursor(Some(id.to_string()));
    }
}
