//! Focus's own surfaces (NT-57; `focus-view.tsx`): C opens a capture that files into my queue
//! (`onRequestCapture`, "New, at the top of Up next"), W the hand-off (`focus-hand-off.tsx`). A
//! hand-off writes the waiting mark and its check-back as one command with one Undo, leaves the
//! note as a comment, and puts the moment between two tasks in Now's place.
//!
//! The trap: both are dialogs on the window's modal stack, so their fields take the keyboard once
//! they are drawn (focus moves in on the next frame).

use std::cell::RefCell;
use std::rc::Rc;

use moduo_tasks_ui::capture::CaptureDialog;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::focus_hand_off::{HandOffEvent, HandOffForm};
use moduo_tasks_ui::focus_view::FocusIntent;
use moduo_tasks_ui::words::clock;
use moduo_ui::gpui::{prelude::*, App, WeakEntity, Window};
use moduo_ui::primitives::{open_dialog, Dialog, ModalHandle};

use crate::tasks_frame::TasksFrame;
use crate::tasks_ops::StructureCmd;
use crate::tasks_project::send;

/// What the Focus screen asked for.
pub fn on_intent(
    frame: &WeakEntity<TasksFrame>,
    intent: FocusIntent,
    window: &mut Window,
    cx: &mut App,
) {
    match intent {
        FocusIntent::Capture => open_capture(frame, window, cx),
        FocusIntent::HandOff { id } => open_hand_off(frame, id, window, cx),
        // A subtask on the Now card: the same status change the detail's checklist sends.
        FocusIntent::Check { id, done } => {
            use moduo_contracts::vocab::TaskStatusCategory as C;
            let target = moduo_tasks_core::statuses::StatusTarget::Category(if done {
                C::Done
            } else {
                C::Todo
            });
            crate::tasks_frame::send_edit(frame, TaskEdit::Status { id, target }, cx);
        }
        other => send(frame, StructureCmd::Focus(other), cx),
    }
}

fn can_edit(frame: &WeakEntity<TasksFrame>, cx: &App) -> bool {
    frame.upgrade().is_some_and(|f| f.read(cx).can_edit())
}

/// C: a capture into my queue, kept open for the next one until Esc.
fn open_capture(frame: &WeakEntity<TasksFrame>, window: &mut Window, cx: &mut App) {
    if !can_edit(frame, cx) {
        return;
    }
    let view = cx.new(|cx| CaptureDialog::new("today", true, clock(), window, cx));
    let fr = frame.clone();
    let handle: Rc<RefCell<Option<ModalHandle>>> = Rc::default();
    let h2 = handle.clone();
    view.update(cx, |d, _| {
        d.on_edit(move |edit, _, cx| crate::tasks_frame::send_edit(&fr, edit, cx));
        d.on_close(move |w, cx| {
            if let Some(h) = h2.borrow().as_ref() {
                h.close(w, cx);
            }
        });
    });
    let v = view.clone();
    let opened = open_dialog(
        window,
        cx,
        Dialog::new("focus-capture")
            .title("New task")
            .content(move |_, _, _| v.clone().into_any_element()),
    );
    *handle.borrow_mut() = Some(opened);
    window.defer(cx, move |w, cx| {
        view.update(cx, |d, cx| d.focus(w, cx));
    });
}

/// W: who or what it waits on, a check-back and a note; then the between state.
fn open_hand_off(frame: &WeakEntity<TasksFrame>, id: String, window: &mut Window, cx: &mut App) {
    if !can_edit(frame, cx) {
        return;
    }
    let form = cx.new(|cx| HandOffForm::new(clock(), window, cx));
    let handle: Rc<RefCell<Option<ModalHandle>>> = Rc::default();
    let (fr, h2) = (frame.clone(), handle.clone());
    form.update(cx, |f, _| {
        f.on_event(move |event, w, cx| {
            if let Some(h) = h2.borrow().as_ref() {
                h.close(w, cx);
            }
            let HandOffEvent::Submit(hand_off) = event else {
                return;
            };
            let note = hand_off.note.clone();
            send(
                &fr,
                StructureCmd::HandOff {
                    id: id.clone(),
                    hand_off,
                },
                cx,
            );
            if !note.is_empty() {
                let body = format!("Where I left off: {note}");
                crate::tasks_frame::send_edit(
                    &fr,
                    TaskEdit::PostComment {
                        id: id.clone(),
                        body,
                    },
                    cx,
                );
            }
            if let Some(f) = fr.upgrade() {
                let focus = f.read(cx).focus().clone();
                focus.update(cx, |v, cx| v.handed_off(&id, cx));
            }
        })
    });
    let v = form.clone();
    let opened = open_dialog(
        window,
        cx,
        Dialog::new("focus-hand-off")
            .title("Hand off")
            .content(move |_, _, _| v.clone().into_any_element()),
    );
    *handle.borrow_mut() = Some(opened);
    window.defer(cx, move |w, cx| {
        form.update(cx, |f, cx| f.focus(w, cx));
    });
}
