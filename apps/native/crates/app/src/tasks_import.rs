//! "Import tasks…" in the app (NT-54; `use-task-import.tsx`): the dialog opens from the rail, the
//! file comes from the native open panel and is read off the main thread, and the run is the
//! commands' `start_import` on the stores' thread.
//!
//! The traps: the run's reports go to `Places` (the frame's), never the dialog's, so closing the
//! dialog never stops it; Stop asks the run to stop between tasks; an Undo made from the toast
//! shows in the dialog (`ImportHandle::undone`), so Undo is offered once.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use futures::FutureExt as _;
use moduo_tasks_core::importers::plan::{ImportPlan, Member, IMPORT_MAX_BYTES};
use moduo_tasks_core::importers::run::{
    ContextTask, ImportContext, ImportOutcome, ImportPeople, NamedProject,
};
use moduo_tasks_store::store::{new_entry_id, Snapshot};
use moduo_tasks_ui::import_dialog::{ImportIntent, ImportSetup, TaskImportDialog};
use moduo_ui::gpui::{prelude::*, App, Entity, PathPromptOptions, Window};
use moduo_ui::primitives::{open_dialog, Dialog};

use crate::tasks_places::{ask, job, send, PlaceIntent, Places};

/// What the run tells the app.
enum ImportEvent {
    Progress(usize, usize),
    Finished(ImportOutcome, Vec<String>),
    Undone(String),
}

/// A picked file, read.
#[derive(Debug, PartialEq)]
pub enum PickedFile {
    Text { name: String, text: String },
    TooBig(usize),
    Unreadable(String),
}

/// Read a picked file (off the main thread): too big is said before reading it.
pub fn read_picked(path: &Path) -> PickedFile {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    match std::fs::metadata(path) {
        Ok(m) if m.len() as usize > IMPORT_MAX_BYTES => PickedFile::TooBig(m.len() as usize),
        Ok(_) => match std::fs::read(path) {
            Ok(bytes) => PickedFile::Text {
                name,
                text: String::from_utf8_lossy(&bytes).into_owned(),
            },
            Err(e) => PickedFile::Unreadable(e.to_string()),
        },
        Err(e) => PickedFile::Unreadable(e.to_string()),
    }
}

/// What's in the workspace now, as the run reads it (`TaskCommands::import_context`).
pub fn context_of(snap: &Snapshot, ws: &str, user: &str) -> ImportContext {
    let projects = snap
        .buckets
        .iter()
        .filter(|b| !b.is_system && b.deleted_at.is_none() && b.archived_at.is_none())
        .map(|b| NamedProject {
            id: b.id.clone(),
            name: b.name.clone(),
        })
        .collect();
    let tasks = snap
        .tasks
        .iter()
        .chain(snap.archived_tasks.iter())
        .map(|t| ContextTask {
            id: t.id.clone(),
            bucket_id: t.bucket_id.clone(),
            parent_id: t.parent_id.clone(),
            position: t.position.clone(),
            creator_id: t.creator_id.clone(),
            imported_from: t.imported_from.clone().flatten(),
            section_id: t.section_id.clone().flatten(),
        })
        .collect();
    ImportContext {
        workspace_id: ws.into(),
        user_id: user.into(),
        projects,
        sections: snap.sections.as_ref().clone(),
        tasks,
    }
}

fn setup(places: &Entity<Places>, cx: &App) -> Option<ImportSetup> {
    let f = places.read(cx).frame.upgrade()?;
    let f = f.read(cx);
    let (user, ws, snap) = (
        f.user().to_string(),
        f.workspace().to_string(),
        f.snapshot(),
    );
    let zone = jiff::tz::TimeZone::system()
        .iana_name()
        .unwrap_or("UTC")
        .to_string();
    Some(ImportSetup {
        // The member list isn't read on this side yet: the file's people map to you or nobody.
        members: vec![Member {
            user_id: user.clone(),
            full_name: "You".into(),
            can_take_tasks: true,
        }],
        user_email: None,
        zone,
        context: context_of(&snap, &ws, &user),
        user_id: user,
    })
}

/// "Import tasks…": the dialog (the one already running, when there is one), with your imports.
pub fn open(places: &Entity<Places>, window: &mut Window, cx: &mut App) {
    let existing = places.read(cx).import.clone();
    let dialog = match existing {
        Some(d) => d,
        None => {
            let Some(setup) = setup(places, cx) else {
                return;
            };
            let me = places.downgrade();
            let d = cx.new(|_| {
                let mut d = TaskImportDialog::new(setup);
                d.on_intent(move |i, w, cx| send(&me, PlaceIntent::Import(i), w, cx));
                d
            });
            places.update(cx, |p, _| p.import = Some(d.clone()));
            d
        }
    };
    let view = dialog.clone();
    let handle = open_dialog(
        window,
        cx,
        // Closable while it runs: the run is the frame's, not the dialog's.
        Dialog::new("task-import").content(move |_, _, _| view.clone().into_any_element()),
    );
    places.update(cx, |p, _| p.import_modal = Some(handle));
    let frame = places.read(cx).frame.clone();
    let rx = ask(&frame, cx, |c| {
        async move { c.list_imports().await }.boxed_local()
    });
    cx.spawn(async move |cx| {
        if let Ok(runs) = rx.await {
            cx.update(|cx| dialog.update(cx, |d, cx| d.set_past_imports(runs, cx)));
        }
    })
    .detach();
}

fn close(places: &Entity<Places>, window: &mut Window, cx: &mut App) {
    if let Some(h) = places.update(cx, |p, _| p.import_modal.take()) {
        h.close(window, cx);
    }
}

/// The native open panel; the file read off the main thread.
fn pick_file(places: &Entity<Places>, cx: &mut App) {
    let Some(dialog) = places.read(cx).import.clone() else {
        return;
    };
    let rx = cx.prompt_for_paths(PathPromptOptions {
        files: true,
        directories: false,
        multiple: false,
        prompt: Some("Import".into()),
    });
    cx.spawn(async move |cx| {
        let Ok(Ok(Some(paths))) = rx.await else {
            return;
        };
        let Some(path) = paths.into_iter().next() else {
            return;
        };
        let read = cx
            .background_executor()
            .spawn(async move { read_picked(&path) })
            .await;
        cx.update(|cx| {
            dialog.update(cx, |d, cx| match read {
                PickedFile::Text { name, text } => d.file_picked(&name, &text, cx),
                PickedFile::TooBig(bytes) => d.file_too_big(bytes, cx),
                PickedFile::Unreadable(why) => d.file_picked(&why, "", cx),
            })
        });
    })
    .detach();
}

/// Start a run on the stores' thread; its reports reach the dialog through `Places`.
fn start(places: &Entity<Places>, plan: ImportPlan, people: ImportPeople, cx: &mut App) {
    let Some(dialog) = places.read(cx).import.clone() else {
        return;
    };
    let frame = places.read(cx).frame.clone();
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<ImportEvent>();
    let stop = Arc::new(AtomicBool::new(false));
    let asked = stop.clone();
    job(&frame, cx, move |c| {
        async move {
            let progress = tx.clone();
            let (handle, run) = c.start_import(
                plan,
                people,
                Box::new(new_entry_id),
                Some(Box::new(move |done, total| {
                    let _ = progress.send(ImportEvent::Progress(done, total));
                })),
            );
            let flag = handle.stop.clone();
            let watch = tokio::task::spawn_local(async move {
                while !asked.load(Ordering::Relaxed) {
                    tokio::time::sleep(Duration::from_millis(100)).await;
                }
                flag.set(true);
            });
            let outcome = run.await;
            watch.abort();
            let names = outcome
                .as_ref()
                .map(|d| d.projects.iter().map(|p| p.name.clone()).collect())
                .unwrap_or_default();
            let _ = tx.send(ImportEvent::Finished(outcome, names));
            // The toast's Undo (offered for a while): the dialog shows what it said.
            for _ in 0..1200 {
                tokio::time::sleep(Duration::from_millis(500)).await;
                let said = handle.undone.borrow().clone();
                if let Some(said) = said {
                    let _ = tx.send(ImportEvent::Undone(said));
                    return;
                }
                if tx.is_closed() {
                    return;
                }
            }
        }
        .boxed_local()
    });
    let reports = cx.spawn(async move |cx| {
        while let Some(event) = rx.recv().await {
            cx.update(|cx| {
                dialog.update(cx, |d, cx| match event {
                    ImportEvent::Progress(done, total) => d.set_progress(done, total, cx),
                    ImportEvent::Finished(outcome, names) => d.finished(outcome, names, cx),
                    ImportEvent::Undone(said) => d.undone(Some(said), cx),
                })
            });
        }
    });
    places.update(cx, |p, _| {
        p.import_run = Some(reports);
        p.import_stop = Some(stop);
    });
}

/// An import intent, to its command.
pub fn run(places: &Entity<Places>, intent: ImportIntent, window: &mut Window, cx: &mut App) {
    match intent {
        ImportIntent::PickFile => pick_file(places, cx),
        ImportIntent::Run { plan, people } => start(places, plan, people, cx),
        ImportIntent::Stop => {
            if let Some(s) = &places.read(cx).import_stop {
                s.store(true, Ordering::Relaxed);
            }
        }
        ImportIntent::Undo { import_id } => {
            let (frame, dialog) = {
                let p = places.read(cx);
                (p.frame.clone(), p.import.clone())
            };
            let rx = ask(&frame, cx, move |c| {
                async move { c.undo_import(&import_id).await }.boxed_local()
            });
            cx.spawn(async move |cx| {
                let said = rx.await.ok().flatten();
                if let Some(d) = dialog {
                    cx.update(|cx| d.update(cx, |d, cx| d.undone(said, cx)));
                }
            })
            .detach();
        }
        ImportIntent::OpenProject(id) => {
            close(places, window, cx);
            let frame = places.read(cx).frame.clone();
            frame.update(cx, |f, cx| f.pick(&id, cx)).ok();
        }
        ImportIntent::Close => close(places, window, cx),
    }
}
