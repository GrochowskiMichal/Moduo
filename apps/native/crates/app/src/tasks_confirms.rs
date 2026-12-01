//! The rail's confirms (NT-57; `delete-bucket-dialog.tsx`): Delete project… asks first and says
//! where the tasks go; Archive… asks Won't do · Move · Keep when the project has open work and
//! archives at once when it has none.
//!
//! The trap: Cancel (or Esc) writes nothing; only an answer sends.

use std::cell::RefCell;
use std::rc::Rc;

use moduo_tasks_commands::CloseChoice;
use moduo_tasks_core::sidebar::{project_delete_summary, project_open_work};
use moduo_tasks_ui::project_confirms::{project_delete_text, ArchiveAnswer, ArchiveDialog};
use moduo_tasks_ui::rail_view::RailIntent;
use moduo_ui::gpui::{prelude::*, App, Entity, Window};
use moduo_ui::primitives::{open_alert, open_dialog, AlertDialog, Dialog, ModalHandle};

use crate::tasks_frame::TasksFrame;
use crate::tasks_ops::StructureCmd;
use crate::tasks_project::{send, send_rail};

/// Archive… and Delete project… ask first: true when this intent is handled here.
pub fn rail_confirm(
    frame: &Entity<TasksFrame>,
    intent: &RailIntent,
    window: &mut Window,
    cx: &mut App,
) -> bool {
    match intent {
        RailIntent::ArchiveProject { id } => archive(frame, id, window, cx),
        RailIntent::DeleteProject { id } => confirm_delete(frame, id, window, cx),
        _ => return false,
    }
    true
}

fn archive(frame: &Entity<TasksFrame>, id: &str, window: &mut Window, cx: &mut App) {
    let snap = frame.read(cx).snapshot();
    let Some(bucket) = snap.buckets.iter().find(|b| b.id == id) else {
        return;
    };
    let weak = frame.downgrade();
    let open = project_open_work(&snap.tasks, id).open.len();
    if open == 0 {
        let cmd = StructureCmd::Archive {
            id: id.into(),
            choice: CloseChoice::Keep,
        };
        send(&weak, cmd, cx);
        return;
    }
    let others = snap
        .buckets
        .iter()
        .filter(|b| b.id != id && !b.is_system)
        .map(|b| (b.id.clone(), b.name.clone()))
        .collect();
    let view = cx.new(|_| ArchiveDialog::new(&bucket.name, open, others));
    let handle: Rc<RefCell<Option<ModalHandle>>> = Rc::default();
    let (h2, pid) = (handle.clone(), id.to_string());
    view.update(cx, |d, _| {
        d.on_answer(move |answer, w, cx| {
            if let Some(h) = h2.borrow().as_ref() {
                h.close(w, cx);
            }
            let choice = match answer {
                ArchiveAnswer::Cancel => return,
                ArchiveAnswer::Keep => CloseChoice::Keep,
                ArchiveAnswer::WontDo => CloseChoice::WontDo,
                ArchiveAnswer::Move(to) => CloseChoice::Move(to),
            };
            let cmd = StructureCmd::Archive {
                id: pid.clone(),
                choice,
            };
            send(&weak, cmd, cx);
        })
    });
    let v = view.clone();
    let opened = open_dialog(
        window,
        cx,
        Dialog::new("project-archive").content(move |_, _, _| v.clone().into_any_element()),
    );
    *handle.borrow_mut() = Some(opened);
}

fn confirm_delete(frame: &Entity<TasksFrame>, id: &str, window: &mut Window, cx: &mut App) {
    let snap = frame.read(cx).snapshot();
    let Some(bucket) = snap.buckets.iter().find(|b| b.id == id) else {
        return;
    };
    let summary = project_delete_summary(&snap.tasks, id, Some(&snap.user_id));
    let (title, said) = project_delete_text(&bucket.name, &summary);
    let (weak, pid) = (frame.downgrade(), id.to_string());
    open_alert(
        window,
        cx,
        AlertDialog::new("project-delete")
            .title(title)
            .description(said)
            .action("Delete project")
            .destructive()
            .on_action(move |_, cx| {
                send_rail(&weak, RailIntent::DeleteProject { id: pid.clone() }, cx)
            }),
    );
}
