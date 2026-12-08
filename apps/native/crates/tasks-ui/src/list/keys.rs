//! The List's keys (old `list_actions.rs` `bind_actions`): the registry's `Tasks` scope, routed
//! here by `TasksUi::key` while the List is the centre (or after the Board passed one on).
//!
//! The trap: answer false only where the old list propagated (Esc with nothing to clear, ⌫ and
//! ⇧A without a selection, ⏎ without a cursor), so a wider scope can take the key.

use moduo_tasks_core::bulk::BulkChange;
use moduo_tasks_core::selection::step_cursor;

use super::inbox::TriageMenu;
use super::{ListState, Picker};
use crate::keys::TaskKey;
use crate::ui::{Ctx, Out, UiRequest};

impl ListState {
    pub(crate) fn handle_key(&mut self, key: TaskKey, ctx: &Ctx, out: &mut Out) -> bool {
        use TaskKey as K;
        match key {
            K::CursorNext => self.step(1, ctx, out),
            K::CursorPrev => self.step(-1, ctx, out),
            K::ClearCursor => {
                if self.cancel_drag() || self.clear_selection(ctx, out) {
                    return true;
                }
                if ctx.cursor.is_none() {
                    return false;
                }
                out.cursor(None);
            }
            K::ToggleDone => {
                if !self.bulk_key(Some(BulkChange::Complete), ctx, out) {
                    self.toggle_done(ctx, out)
                }
            }
            K::EditTitle => {
                if !self.bulk_key(None, ctx, out) {
                    self.edit_key(ctx, out)
                }
            }
            K::DeleteTask => {
                if !self.bulk_delete(ctx, out) {
                    self.delete(ctx, out)
                }
            }
            K::BulkDelete => return self.bulk_delete(ctx, out),
            K::AssignToMe => {
                let me = Some(ctx.snapshot.user_id.clone());
                return self.bulk_key(Some(BulkChange::Assign(me)), ctx, out);
            }
            K::ExtendNext => self.extend(1, ctx, out),
            K::ExtendPrev => self.extend(-1, ctx, out),
            K::SelectAll => self.select_every(ctx, out),
            K::MoveUp => self.step_move(-1, ctx, out),
            K::MoveDown => self.step_move(1, ctx, out),
            K::DayLater => self.move_days(1, ctx, out),
            K::DayEarlier => self.move_days(-1, ctx, out),
            K::WeekLater => self.move_days(7, ctx, out),
            K::WeekEarlier => self.move_days(-7, ctx, out),
            K::OpenTask => match (*ctx.cursor).clone() {
                Some(id) => out.request(UiRequest::OpenPage(id)),
                None => return false,
            },
            K::ExpandRow => self.expand(ctx),
            K::CollapseRow => self.collapse(ctx, out),
            K::Nest => {
                if !self.bulk_key(None, ctx, out) {
                    self.nest(ctx, out)
                }
            }
            K::Unnest => {
                if !self.bulk_key(None, ctx, out) {
                    self.unnest(ctx, out)
                }
            }
            K::Capture | K::NewTask => self.open_capture(ctx, out),
            K::FocusSearch => self.focus_search(out),
            K::OpenFilter => self.open_filter(),
            K::OpenStatus => {
                if !self.open_bulk_status(ctx, out) {
                    self.open_picker(Picker::Status, ctx)
                }
            }
            K::OpenProject => self.key_picker(Picker::Project, ctx, out),
            K::OpenSchedule => self.key_picker(Picker::Schedule, ctx, out),
            K::OpenDue => self.key_picker(Picker::Due, ctx, out),
            K::TriageAccept => {
                self.triage_menu(TriageMenu::File, ctx);
            }
            K::TriageDecline => {
                self.triage_decline(ctx, out);
            }
            K::TriageDuplicate => {
                self.triage_menu(TriageMenu::Duplicate, ctx);
            }
            K::TriageSnooze => {
                self.triage_menu(TriageMenu::Snooze, ctx);
            }
            K::ToggleQueue => {
                self.toggle_queue_key(ctx, out);
            }
            K::FocusOn => {
                self.focus_on_key(ctx, out);
            }
            _ => return false,
        }
        true
    }

    /// ↓ (1) ↑ (-1): the cursor to the next or previous row, reported only when it moves.
    fn step(&mut self, delta: i32, ctx: &Ctx, out: &mut Out) {
        let order = self.order();
        if let Some(next) = step_cursor(ctx.cursor.as_deref(), delta, &order) {
            if Some(next.as_str()) != ctx.cursor.as_deref() {
                out.cursor(Some(next));
            }
        }
    }

    /// s · d · p: with a selection the key is swallowed (the old list's), else the cursor's picker.
    fn key_picker(&mut self, kind: Picker, ctx: &Ctx, out: &mut Out) {
        if !self.bulk_key(None, ctx, out) {
            self.open_picker(kind, ctx);
        }
    }
}
