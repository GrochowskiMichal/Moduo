//! Templates in the app (NT-54; `use-template-actions.tsx`): the Templates place's list and editor,
//! its dialogs, and "Save as template…" from the detail header. Each `TemplateIntent` becomes one
//! Tasks command (`templates_cmds.rs`) on the stores' thread.
//!
//! The traps: templates are read on demand, never synced, so the list is read again after each
//! change; a dialog closes when its command is sent, and a project made from one opens.

use futures::FutureExt as _;
use moduo_contracts::vocab::TemplateKind;
use moduo_tasks_store::store::new_entry_id;
use moduo_tasks_store::templates::{ApplyTaskTemplate, ProjectCopy, TemplateOps};
use moduo_tasks_ui::template_dialogs::{
    ProjectCopyDialog, SaveTemplateDialog, TaskFromTemplateDialog,
};
use moduo_tasks_ui::template_editor::TemplateEditor;
use moduo_tasks_ui::templates_view::{OnTemplateIntent, TemplateIntent};
use moduo_ui::gpui::{prelude::*, AnyElement, App, Context, Entity, Render, Window};
use moduo_ui::primitives::{open_dialog, Dialog};

use crate::tasks_frame::TasksConnection;
use crate::tasks_places::{ask, job, send, PlaceIntent, Places};

fn sink(places: &Entity<Places>) -> OnTemplateIntent {
    let me = places.downgrade();
    std::rc::Rc::new(move |i, w, cx| send(&me, PlaceIntent::Template(i), w, cx))
}

fn today() -> String {
    jiff::Timestamp::now()
        .to_zoned_datetime(jiff::tz::TimeZone::system())
        .date()
        .to_string()
}

/// Read the list (through the signed-in connection; nothing without one).
pub(crate) fn read_list(p: &mut Places, cx: &mut Context<Places>) {
    let Some(conn) = cx.try_global::<TasksConnection>().cloned() else {
        return;
    };
    let Some((_, ws, _)) = crate::tasks_places::who(&p.frame, cx) else {
        return;
    };
    let read = crate::runtime::spawn_io(cx, async move {
        TemplateOps::new(&conn.client)
            .list_templates(&ws)
            .await
            .ok()
    });
    cx.spawn(async move |me, cx| {
        if let Some(list) = read.await {
            me.update(cx, |p, cx| p.set_templates(list, cx)).ok();
        }
    })
    .detach();
}

/// Read one template with its body, for the editor.
fn read_one(places: &Entity<Places>, kind: TemplateKind, id: String, cx: &mut App) {
    let Some(conn) = cx.try_global::<TasksConnection>().cloned() else {
        return;
    };
    let Some((_, ws, _)) = crate::tasks_places::who(&places.read(cx).frame, cx) else {
        return;
    };
    let read = crate::runtime::spawn_io(cx, async move {
        TemplateOps::new(&conn.client)
            .get_template(&ws, kind, &id)
            .await
            .ok()
            .flatten()
    });
    let weak = places.downgrade();
    cx.spawn(async move |cx| {
        if let Some(t) = read.await {
            weak.update(cx, |p, cx| {
                p.editor_next = Some(t);
                p.redraw(cx);
            })
            .ok();
        }
    })
    .detach();
}

/// Open a template dialog (one at a time).
fn show<V: Render>(
    places: &Entity<Places>,
    id: &'static str,
    view: Entity<V>,
    window: &mut Window,
    cx: &mut App,
) {
    let handle = open_dialog(
        window,
        cx,
        Dialog::new(id)
            .close_button(false)
            .content(move |_, _, _| view.clone().into_any_element()),
    );
    places.update(cx, |p, cx| {
        p.close_dialog(window, cx);
        p.dialog = Some(handle);
    });
}

/// "Save as template…" on a task (the detail header).
pub fn open_save_as(
    places: &Entity<Places>,
    task_id: &str,
    title: &str,
    window: &mut Window,
    cx: &mut App,
) {
    let s = sink(places);
    let view = cx.new(|cx| {
        let mut d = SaveTemplateDialog::new(TemplateKind::Task, task_id, title, true, window, cx);
        d.on_intent_rc(s);
        d
    });
    show(places, "template-save-dialog", view, window, cx);
}

fn open_copy(places: &Entity<Places>, picked: Option<String>, window: &mut Window, cx: &mut App) {
    let (s, list) = (sink(places), places.read(cx).template_list.clone());
    let view = cx.new(|cx| {
        let mut d = ProjectCopyDialog::from_template(list, picked, today(), window, cx);
        d.on_intent_rc(s);
        d
    });
    show(places, "project-copy-dialog", view, window, cx);
}

fn open_apply(places: &Entity<Places>, id: &str, window: &mut Window, cx: &mut App) {
    let p = places.read(cx);
    let Some(t) = p.template_list.iter().find(|t| t.id == id).cloned() else {
        return;
    };
    let projects = p
        .frame
        .upgrade()
        .map(|f| f.read(cx).snapshot().buckets.as_ref().clone())
        .unwrap_or_default();
    let s = sink(places);
    let view = cx.new(|cx| {
        let mut d = TaskFromTemplateDialog::new(t, None, projects, today(), window, cx);
        d.on_intent_rc(s);
        d
    });
    show(places, "template-apply-dialog", view, window, cx);
}

/// "Duplicate project…" and "New project from template…" from the rail: true when handled.
pub fn rail_dialog(
    frame: &Entity<crate::tasks_frame::TasksFrame>,
    intent: &moduo_tasks_ui::rail_view::RailIntent,
    window: &mut Window,
    cx: &mut App,
) -> bool {
    use moduo_tasks_ui::rail_view::RailIntent;
    let places = frame.read(cx).places().clone();
    match intent {
        RailIntent::NewProjectFromTemplate => {
            // The list is read on demand: read it for the dialog's next open too.
            places.update(cx, read_list);
            open_copy(&places, None, window, cx);
            true
        }
        RailIntent::DuplicateProject { id } => {
            let Some(b) = frame
                .read(cx)
                .snapshot()
                .buckets
                .iter()
                .find(|b| &b.id == id)
                .cloned()
            else {
                return true;
            };
            let dated = b.starts_on.is_some() || b.target_on.is_some();
            let s = sink(&places);
            let view = cx.new(|cx| {
                let mut d =
                    ProjectCopyDialog::duplicate(&b.id, &b.name, dated, true, today(), window, cx);
                d.on_intent_rc(s);
                d
            });
            show(&places, "project-copy-dialog", view, window, cx);
            true
        }
        _ => false,
    }
}

/// Read the list again once `rx` answers.
fn reread_after<T: 'static>(
    places: &Entity<Places>,
    rx: tokio::sync::oneshot::Receiver<T>,
    cx: &mut App,
) {
    let weak = places.downgrade();
    cx.spawn(async move |cx| {
        if rx.await.is_ok() {
            weak.update(cx, |p, cx| p.reread(cx)).ok();
        }
    })
    .detach();
}

/// A template intent, to its command.
pub fn run(places: &Entity<Places>, intent: TemplateIntent, window: &mut Window, cx: &mut App) {
    let frame = places.read(cx).frame.clone();
    match intent {
        TemplateIntent::Open { id, kind } => read_one(places, kind, id, cx),
        TemplateIntent::Use { id, kind } => match kind {
            TemplateKind::Task => open_apply(places, &id, window, cx),
            TemplateKind::Project => open_copy(places, Some(id), window, cx),
        },
        TemplateIntent::NewProjectFromTemplate => open_copy(places, None, window, cx),
        TemplateIntent::Share { id, kind, shared } => {
            let rx = ask(&frame, cx, move |c| {
                async move { c.share_template(kind, &id, shared).await.is_some() }.boxed_local()
            });
            reread_after(places, rx, cx);
        }
        TemplateIntent::Delete { id, kind } => {
            let name = places
                .read(cx)
                .template_list
                .iter()
                .find(|t| t.id == id)
                .map_or_else(|| "Template".into(), |t| t.name.clone());
            let rx = ask(&frame, cx, move |c| {
                async move { c.delete_template(kind, &id, &name).await }.boxed_local()
            });
            reread_after(places, rx, cx);
        }
        TemplateIntent::SaveAs {
            kind,
            source_id,
            name,
        } => {
            places.update(cx, |p, cx| p.close_dialog(window, cx));
            job(&frame, cx, move |c| {
                async move {
                    c.save_as_template(kind, &source_id, &name).await;
                }
                .boxed_local()
            });
        }
        TemplateIntent::ApplyTask {
            template_id,
            title,
            project_id,
            date,
        } => {
            places.update(cx, |p, cx| p.close_dialog(window, cx));
            let input = ApplyTaskTemplate {
                id: new_entry_id(),
                title: Some(title),
                project_id,
                section_id: None,
                date: date.map(Some),
                assignee_id: None,
            };
            job(&frame, cx, move |c| {
                async move {
                    c.apply_task_template(&template_id, &input).await;
                }
                .boxed_local()
            });
        }
        TemplateIntent::CopyProject {
            template_id,
            project_id,
            name,
            starts_on,
            keep_people,
        } => {
            places.update(cx, |p, cx| p.close_dialog(window, cx));
            let input = ProjectCopy {
                id: new_entry_id(),
                name: Some(name),
                starts_on: Some(starts_on),
                area_id: None,
                keep_people: Some(keep_people),
            };
            let rx = ask(&frame, cx, move |c| {
                async move {
                    c.copy_project(template_id.as_deref(), project_id.as_deref(), &input)
                        .await
                }
                .boxed_local()
            });
            // The new project opens.
            cx.spawn(async move |cx| {
                if let Ok(Some(id)) = rx.await {
                    frame.update(cx, |f, cx| f.pick(&id, cx)).ok();
                }
            })
            .detach();
        }
        TemplateIntent::Save { id, kind, patch } => {
            let rx = ask(&frame, cx, move |c| {
                async move { c.save_template_edit(kind, &id, &patch).await }.boxed_local()
            });
            let weak = places.downgrade();
            cx.spawn(async move |cx| {
                if let Ok(Some(t)) = rx.await {
                    weak.update(cx, |p, cx| {
                        p.editor_next = Some(t);
                        p.reread(cx);
                        p.redraw(cx);
                    })
                    .ok();
                }
            })
            .detach();
        }
        TemplateIntent::Close => places.update(cx, |p, cx| {
            p.close_dialog(window, cx);
            p.editor = None;
            p.redraw(cx);
        }),
    }
}

/// The Templates place: the editor when a template is open, else the list.
pub fn body(places: &Entity<Places>, window: &mut Window, cx: &mut App) -> AnyElement {
    let next = places.update(cx, |p, _| p.editor_next.take());
    if let Some(t) = next {
        let editor = places.read(cx).editor.clone();
        match editor {
            Some(e) => e.update(cx, |e, cx| e.set_template(Some(t), window, cx)),
            None => {
                let me = places.read(cx).frame.upgrade().map(|f| {
                    let f = f.read(cx);
                    (f.user().to_string(), f.can_edit())
                });
                let can_edit = me.is_some_and(|(u, e)| e && u == t.template.owner_id);
                let s = sink(places);
                let e = cx.new(|cx| {
                    let mut e = TemplateEditor::new(Some(t), can_edit, window, cx);
                    e.on_intent_rc(s);
                    e
                });
                places.update(cx, |p, _| p.editor = Some(e));
            }
        }
    }
    let p = places.read(cx);
    match &p.editor {
        Some(e) => e.clone().into_any_element(),
        None => p.templates.clone().into_any_element(),
    }
}
