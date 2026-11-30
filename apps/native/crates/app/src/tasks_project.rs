//! The project panel in the right pane and its dialogs (NT-35): the panel shows the place's project
//! when no task is open; "Edit statuses…" and drift triage open as dialogs; every edit runs as a
//! Tasks command on the stores' thread (`TasksEngine::structure`).
//!
//! The trap: a dialog draws the snapshot as it is now each time it renders, so an edit that lands
//! shows in it without reopening.

use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::drift_triage::{DriftTriage, TriageIntent};
use moduo_tasks_ui::project_panel::{ProjectIntent, ProjectPanel};
use moduo_tasks_ui::statuses_dialog::{StatusIntent, StatusesDialog};
use moduo_tasks_ui::words::Clock;
use moduo_ui::gpui::{prelude::*, App, Entity, WeakEntity, Window};
use moduo_ui::primitives::{open_dialog, Dialog, ModalHandle};

use crate::tasks_frame::TasksFrame;
use crate::tasks_ops::StructureCmd;

/// A Tasks write on its way to the stores' thread (every one passes `sent`; tests watch them).
// Short-lived and passed by reference: boxing the edit would only cost its readers.
#[allow(clippy::large_enum_variant)]
#[derive(Clone, Debug, PartialEq)]
pub enum Sent {
    Structure(StructureCmd),
    Edit(moduo_tasks_ui::edit::TaskEdit),
    Rail(moduo_tasks_ui::rail_view::RailIntent),
}

struct SentWatch(Rc<dyn Fn(&Sent)>);

impl moduo_ui::gpui::Global for SentWatch {}

/// Watch every Tasks write this app sends (one watcher; tests).
pub fn watch_sent(cx: &mut App, f: impl Fn(&Sent) + 'static) {
    cx.set_global(SentWatch(Rc::new(f)));
}

pub(crate) fn sent(cx: &App, what: Sent) {
    if let Some(w) = cx.try_global::<SentWatch>() {
        (w.0)(&what);
    }
}

/// Send one rail edit for the frame's person and workspace.
pub fn send_rail(
    frame: &WeakEntity<TasksFrame>,
    intent: moduo_tasks_ui::rail_view::RailIntent,
    cx: &mut App,
) {
    let Some(f) = frame.upgrade() else { return };
    sent(cx, Sent::Rail(intent.clone()));
    let (user, ws, can_edit) = {
        let f = f.read(cx);
        (
            f.user().to_string(),
            f.workspace().to_string(),
            f.can_edit(),
        )
    };
    if let Some(engine) = crate::tasks_engine::engine(cx) {
        engine.rail_intent(&user, &ws, can_edit, intent);
    }
}

/// Send one structure command for the frame's person and workspace.
pub fn send(frame: &WeakEntity<TasksFrame>, cmd: StructureCmd, cx: &mut App) {
    let Some(f) = frame.upgrade() else { return };
    sent(cx, Sent::Structure(cmd.clone()));
    let (user, ws, can_edit) = {
        let f = f.read(cx);
        (
            f.user().to_string(),
            f.workspace().to_string(),
            f.can_edit(),
        )
    };
    if let Some(engine) = crate::tasks_engine::engine(cx) {
        engine.structure(&user, &ws, can_edit, cmd);
    }
}

fn statuses_of(snap: &Snapshot, project_id: &str) -> Vec<moduo_contracts::model::ProjectStatus> {
    let own: Vec<_> = snap
        .statuses
        .iter()
        .filter(|s| s.project_id.as_deref() == Some(project_id))
        .cloned()
        .collect();
    if own.is_empty() {
        snap.statuses
            .iter()
            .filter(|s| s.project_id.is_none())
            .cloned()
            .collect()
    } else {
        own
    }
}

fn open_statuses(
    frame: &WeakEntity<TasksFrame>,
    project_id: String,
    window: &mut Window,
    cx: &mut App,
) {
    let Some(f) = frame.upgrade() else { return };
    let snap = f.read(cx).snapshot();
    let name = snap
        .buckets
        .iter()
        .find(|b| b.id == project_id)
        .map(|b| b.name.clone());
    let can_edit = f.read(cx).can_edit();
    let view = cx.new(|_| StatusesDialog::new(name, statuses_of(&snap, &project_id), can_edit));
    let handle: Rc<RefCell<Option<ModalHandle>>> = Rc::default();
    let (fr, h2, pid) = (frame.clone(), handle.clone(), project_id.clone());
    view.update(cx, |d, _| {
        d.on_intent(move |intent, w, cx| {
            if intent == StatusIntent::Close {
                if let Some(h) = h2.borrow().as_ref() {
                    h.close(w, cx);
                }
                return;
            }
            send(
                &fr,
                StructureCmd::Status {
                    project_id: Some(pid.clone()),
                    intent,
                },
                cx,
            );
        })
    });
    let (fr, v) = (frame.clone(), view.clone());
    let opened = open_dialog(
        window,
        cx,
        Dialog::new("statuses-dialog").content(move |_, _, cx| {
            if let Some(f) = fr.upgrade() {
                let set = statuses_of(&f.read(cx).snapshot(), &project_id);
                v.update(cx, |d, cx| d.set_statuses(set, cx));
            }
            v.clone().into_any_element()
        }),
    );
    *handle.borrow_mut() = Some(opened);
}

fn open_triage(
    frame: &WeakEntity<TasksFrame>,
    project_id: String,
    window: &mut Window,
    cx: &mut App,
) {
    let Some(f) = frame.upgrade() else { return };
    let snap = f.read(cx).snapshot();
    let can_edit = f.read(cx).can_edit();
    let name = snap
        .buckets
        .iter()
        .find(|b| b.id == project_id)
        .map(|b| b.name.clone())
        .unwrap_or_default();
    let drifted = move |s: &Snapshot| {
        let now = jiff::Timestamp::now();
        s.tasks
            .iter()
            .filter(|t| t.bucket_id == project_id && moduo_tasks_core::is_drifted(t, now))
            .cloned()
            .collect::<Vec<_>>()
    };
    let view = cx.new(|_| DriftTriage::new(name, drifted(&snap), can_edit, Clock::system(false)));
    let handle: Rc<RefCell<Option<ModalHandle>>> = Rc::default();
    let (fr, h2) = (frame.clone(), handle.clone());
    view.update(cx, |t, _| {
        t.on_intent(move |intent, w, cx| {
            if intent == TriageIntent::Close {
                if let Some(h) = h2.borrow().as_ref() {
                    h.close(w, cx);
                }
                return;
            }
            send(&fr, StructureCmd::Triage(intent), cx);
        })
    });
    let (fr, v) = (frame.clone(), view.clone());
    let opened = open_dialog(
        window,
        cx,
        Dialog::new("drift-triage").content(move |_, _, cx| {
            if let Some(f) = fr.upgrade() {
                let list = drifted(&f.read(cx).snapshot());
                v.update(cx, |t, cx| t.set_tasks(list, cx));
            }
            v.clone().into_any_element()
        }),
    );
    *handle.borrow_mut() = Some(opened);
}

/// The project panel, wired to the frame.
pub fn mount_project_panel(
    frame: WeakEntity<TasksFrame>,
    snapshot: Arc<Snapshot>,
    cx: &mut App,
) -> Entity<ProjectPanel> {
    let panel = cx.new(|_| ProjectPanel::new(snapshot, Clock::system(false)));
    panel.update(cx, |p, _| {
        p.on_intent(move |intent, w, cx| match intent {
            ProjectIntent::EditStatuses { project_id } => open_statuses(&frame, project_id, w, cx),
            ProjectIntent::Triage { project_id } => open_triage(&frame, project_id, w, cx),
            other => send(&frame, StructureCmd::Project(other), cx),
        })
    });
    panel
}

/// The Focus place, wired to the frame (NT-40); Capture and Hand off open their surfaces (NT-57).
pub fn mount_focus(
    frame: WeakEntity<TasksFrame>,
    snapshot: Arc<Snapshot>,
    cx: &mut App,
) -> Entity<moduo_tasks_ui::focus_view::FocusView> {
    let view =
        cx.new(|_| moduo_tasks_ui::focus_view::FocusView::new(snapshot, Clock::system(false)));
    view.update(cx, |v, _| {
        v.on_intent(move |intent, w, cx| crate::tasks_focus::on_intent(&frame, intent, w, cx))
    });
    view
}
