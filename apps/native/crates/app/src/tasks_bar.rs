//! The bottom bar for Tasks (NV-7, `global-bottom-bar.tsx`, `inbox-view.tsx` :329): Search opens the
//! list's search, Quick capture the quick add in the Inbox, + the quick add where you are; in the
//! Inbox with a task under the cursor, the triage actions take the bar's centre.

use moduo_tasks_ui::keys::{
    FocusSearch, NewTask, TriageAccept, TriageDecline, TriageDuplicate, TriageSnooze,
};
use moduo_ui::gpui::{Action, App, Context, Entity, Window};
use std::rc::Rc;

use crate::panels::{BarAction, BarMode, BarModeAction, PanelsShell};
use crate::tasks_frame::TasksFrame;

/// Hooks the bar to the Tasks frame; the shell redraws when the list changes.
pub fn attach(
    shell: PanelsShell,
    frame: &Entity<TasksFrame>,
    cx: &mut Context<PanelsShell>,
) -> PanelsShell {
    let list = frame.read(cx).list().clone();
    cx.observe(&list, |_, _, cx| cx.notify()).detach();
    let (f1, f2) = (frame.clone(), frame.clone());
    shell
        .on_bar(move |action, window, cx| run(&f1, action, window, cx))
        .with_mode(move |cx| triage(&f2, cx))
}

/// Focuses the list, then hands it the action, as its key would.
fn to_list(frame: &Entity<TasksFrame>, action: Box<dyn Action>, window: &mut Window, cx: &mut App) {
    let list = frame.read(cx).list().clone();
    let focus = list.update(cx, |l, cx| l.focus_handle(cx));
    focus.focus(window, cx);
    window.dispatch_action(action, cx);
}

/// A project row's +: open that project and its list's new-task row.
pub(crate) fn new_task_in(frame: &Entity<TasksFrame>, id: &str, window: &mut Window, cx: &mut App) {
    frame.update(cx, |f, cx| f.pick(id, cx));
    to_list(frame, Box::new(NewTask), window, cx);
}

fn run(frame: &Entity<TasksFrame>, action: BarAction, window: &mut Window, cx: &mut App) {
    match action {
        BarAction::Search => to_list(frame, Box::new(FocusSearch), window, cx),
        BarAction::Create => to_list(frame, Box::new(NewTask), window, cx),
        BarAction::Compose => {
            frame.update(cx, |f, cx| f.pick("inbox", cx));
            to_list(frame, Box::new(NewTask), window, cx);
        }
    }
}

/// The Inbox's triage (`inbox-triage.ts` TRIAGE_ACTIONS), while a task is under the cursor.
fn triage(frame: &Entity<TasksFrame>, cx: &App) -> Option<BarMode> {
    let list = frame.read(cx).list().read(cx);
    if list.place() != "inbox" || list.cursor().is_none() {
        return None;
    }
    let make = |id: &'static str,
                label: &'static str,
                key: &'static str,
                act: fn() -> Box<dyn Action>| {
        let f = frame.clone();
        BarModeAction {
            id: id.into(),
            label: label.into(),
            key: key.into(),
            run: Rc::new(move |window: &mut Window, cx: &mut App| to_list(&f, act(), window, cx)),
        }
    };
    Some(BarMode {
        label: "Triage".into(),
        actions: vec![
            make("accept", "Accept", "1", || Box::new(TriageAccept)),
            make("decline", "Decline", "2", || Box::new(TriageDecline)),
            make("duplicate", "Duplicate", "3", || Box::new(TriageDuplicate)),
            make("snooze", "Snooze", "H", || Box::new(TriageSnooze)),
        ],
    })
}
