//! The List's key actions, bound on its container (the registry binds the keys in the `Tasks`
//! scope). Apart from the List host to keep it under 32 KB.

use moduo_tasks_core::bulk::BulkChange;
use moduo_ui::gpui::{prelude::*, Context};

use super::{Picker, TaskList};
use crate::keys::*;

impl TaskList {
    /// Every key action the List handles.
    pub(super) fn bind_actions<E: InteractiveElement>(el: E, cx: &mut Context<Self>) -> E {
        el.on_action(cx.listener(|l, _: &CursorNext, w, cx| l.step(1, w, cx)))
            .on_action(cx.listener(|l, _: &CursorPrev, w, cx| l.step(-1, w, cx)))
            .on_action(cx.listener(|l, _: &ClearCursor, w, cx| l.clear(w, cx)))
            .on_action(cx.listener(|l, _: &ToggleDone, w, cx| {
                if !l.bulk_key(Some(BulkChange::Complete), w, cx) {
                    l.toggle_done(w, cx)
                }
            }))
            .on_action(cx.listener(|l, _: &EditTitle, w, cx| {
                if !l.bulk_key(None, w, cx) {
                    l.edit_key(w, cx)
                }
            }))
            .on_action(cx.listener(|l, _: &DeleteTask, w, cx| {
                if !l.bulk_delete(w, cx) {
                    l.delete(w, cx)
                }
            }))
            .on_action(cx.listener(|l, _: &BulkDelete, w, cx| {
                if !l.bulk_delete(w, cx) {
                    cx.propagate();
                }
            }))
            .on_action(cx.listener(|l, _: &AssignToMe, w, cx| {
                let me = Some(l.snapshot.user_id.clone());
                if !l.bulk_key(Some(BulkChange::Assign(me)), w, cx) {
                    cx.propagate();
                }
            }))
            .on_action(cx.listener(|l, _: &ExtendNext, w, cx| l.extend(1, w, cx)))
            .on_action(cx.listener(|l, _: &ExtendPrev, w, cx| l.extend(-1, w, cx)))
            .on_action(cx.listener(|l, _: &SelectAll, w, cx| l.select_every(w, cx)))
            .on_action(cx.listener(|l, _: &MoveUp, w, cx| l.step_move(-1, w, cx)))
            .on_action(cx.listener(|l, _: &MoveDown, w, cx| l.step_move(1, w, cx)))
            .on_action(cx.listener(|l, _: &DayLater, w, cx| l.move_days(1, w, cx)))
            .on_action(cx.listener(|l, _: &DayEarlier, w, cx| l.move_days(-1, w, cx)))
            .on_action(cx.listener(|l, _: &WeekLater, w, cx| l.move_days(7, w, cx)))
            .on_action(cx.listener(|l, _: &WeekEarlier, w, cx| l.move_days(-7, w, cx)))
            .on_action(cx.listener(|l, _: &OpenTask, w, cx| {
                let id = l.cursor.clone();
                match (l.owns_key(w, cx), id, l.on_open.clone()) {
                    (true, Some(id), Some(f)) => w.defer(cx, move |w, cx| f(Some(id), w, cx)),
                    _ => cx.propagate(),
                }
            }))
            .on_action(cx.listener(|l, _: &ExpandRow, w, cx| l.expand(w, cx)))
            .on_action(cx.listener(|l, _: &Nest, w, cx| {
                if !l.bulk_key(None, w, cx) {
                    l.nest(w, cx)
                }
            }))
            .on_action(cx.listener(|l, _: &Capture, w, cx| {
                if l.owns_key(w, cx) {
                    l.open_capture(w, cx);
                }
            }))
            .on_action(cx.listener(|l, _: &NewTask, w, cx| l.open_capture(w, cx)))
            .on_action(cx.listener(|l, _: &FocusSearch, w, cx| {
                if l.owns_key(w, cx) {
                    l.focus_search(w, cx);
                }
            }))
            .on_action(cx.listener(|l, _: &OpenFilter, w, cx| {
                if l.owns_key(w, cx) {
                    l.filter_open.set(true);
                    cx.notify();
                }
            }))
            .on_action(cx.listener(|l, _: &Unnest, w, cx| {
                if !l.bulk_key(None, w, cx) {
                    l.unnest(w, cx)
                }
            }))
            .on_action(cx.listener(|l, _: &OpenStatus, w, cx| {
                if !l.open_bulk_status(w, cx) {
                    l.open_picker(Picker::Status, w, cx)
                }
            }))
            .on_action(
                cx.listener(|l, _: &OpenProject, w, cx| l.key_picker(Picker::Project, w, cx)),
            )
            .on_action(
                cx.listener(|l, _: &OpenSchedule, w, cx| l.key_picker(Picker::Schedule, w, cx)),
            )
            .on_action(cx.listener(|l, _: &OpenDue, w, cx| l.key_picker(Picker::Due, w, cx)))
            .on_action(cx.listener(|l, _: &CollapseRow, w, cx| l.collapse(w, cx)))
            .on_action(cx.listener(|l, _: &TriageAccept, w, cx| {
                l.triage_menu(super::inbox_impl::TriageMenu::File, w, cx)
            }))
            .on_action(cx.listener(|l, _: &TriageDecline, w, cx| l.triage_decline(w, cx)))
            .on_action(cx.listener(|l, _: &ToggleQueue, w, cx| l.toggle_queue_key(w, cx)))
            .on_action(cx.listener(|l, _: &FocusOn, w, cx| l.focus_on_key(w, cx)))
            .on_action(cx.listener(|l, _: &TriageDuplicate, w, cx| {
                l.triage_menu(super::inbox_impl::TriageMenu::Duplicate, w, cx)
            }))
            .on_action(cx.listener(|l, _: &TriageSnooze, w, cx| {
                l.triage_menu(super::inbox_impl::TriageMenu::Snooze, w, cx)
            }))
    }
}
