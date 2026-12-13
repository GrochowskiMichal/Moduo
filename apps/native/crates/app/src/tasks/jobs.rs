//! Every `TasksIntent` the stores' thread answers, as a [`Job`]: a write through the commands
//! (`tasks::ops`), a read whose answer goes back to the views as a `Reply`. The window's own part
//! (prefs, device files, the clipboard, file panels, toasts) is `tasks::host`'s.
//!
//! The traps this file exists for:
//!   - **A command reads the store's rows when it runs**, never the rows the views drew: each job
//!     takes the snapshot on the stores' thread (`StoreCx::snapshot`).
//!   - **Read-on-demand places are read again after each change made there** (Templates, Recently
//!     deleted): the job that wrote also reads and replies.
//!   - **Comments don't sit in the store**: a comment op goes to the server, then the thread is read
//!     again for the pane.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use futures::FutureExt as _;
use moduo_contracts::vocab::TaskStatusCategory as C;
use moduo_tasks_commands::{CloseChoice, NewView, StatusEdit, ViewDirection};
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_core::inbox::{decline_comment, duplicate_comment};
use moduo_tasks_core::statuses::{StatusKey, StatusTarget};
use moduo_tasks_core::write_plan::BulkWrite;
use moduo_tasks_store::ops::StatusPatch;
use moduo_tasks_store::store::{new_entry_id, Snapshot};
use moduo_tasks_store::templates::{ApplyTaskTemplate, ProjectCopy};
use moduo_tasks_supabase::templates::TemplateOps;
use moduo_tasks_ui::edit::TaskEdit;
use moduo_tasks_ui::intent::{
    ArchiveAnswer, FocusIntent, HeaderIntent, ImportIntent, InboxIntent, MoveScope, ProjectIntent,
    RelationIntent, RepeatIntent, StatusIntent, TemplateIntent, TimeIntent, TrashIntent,
    TriageIntent, ViewIntent,
};
use moduo_tasks_ui::{Reply, TasksIntent};

use crate::tasks::engine::{Job, StoreCx, StoreEvent};

/// What a job needs from the window that the intent doesn't carry.
#[derive(Clone, Default)]
pub struct JobArgs {
    /// The task whose time entries are open.
    pub time_open: Option<String>,
    /// The open time report's project.
    pub report_project: Option<String>,
    /// The import run's Stop (the window sets it).
    pub import_stop: Option<Arc<AtomicBool>>,
}

fn job<F>(f: impl FnOnce(StoreCx) -> F + Send + 'static) -> Option<Job>
where
    F: std::future::Future<Output = ()> + 'static,
{
    Some(Box::new(move |cx| f(cx).boxed_local()))
}

/// The job an intent runs on the stores' thread; None for what isn't the stores' (the window's
/// own, or what stays inside the views).
pub fn job_of(intent: TasksIntent, args: &JobArgs) -> Option<Job> {
    match intent {
        TasksIntent::List(i) => job(move |cx| async move {
            let task = match &i {
                moduo_tasks_ui::intent::ListIntent::ToggleDone(id) => {
                    cx.snapshot().tasks.iter().find(|t| &t.id == id).cloned()
                }
                _ => None,
            };
            crate::tasks::ops::run(&cx.commands, task, i).await
        }),
        TasksIntent::Edit(edit) => job(move |cx| async move { edit_job(&cx, edit).await }),
        TasksIntent::Bulk(i) => job(move |cx| async move {
            crate::tasks::ops::run_bulk(&cx.commands, &cx.snapshot(), i).await
        }),
        TasksIntent::Drop(w) => job(move |cx| async move {
            crate::tasks::ops::run_drop(&cx.commands, &cx.snapshot(), w).await
        }),
        TasksIntent::DropMany { writes, label } => job(move |cx| async move {
            let opts = moduo_tasks_commands::BulkWriteOptions::new(move |_, _| label.clone());
            cx.commands.bulk_write(&writes, opts).await;
        }),
        TasksIntent::RailDrop(a) => job(move |cx| async move {
            crate::tasks::ops::run_rail_drop(&cx.commands, &cx.snapshot(), a).await
        }),
        TasksIntent::Rail(i) => {
            job(move |cx| async move { crate::tasks::ops::run_rail(&cx.commands, i).await })
        }
        TasksIntent::Inbox(InboxIntent::Snooze { .. }) => None,
        TasksIntent::Inbox(i) => job(move |cx| async move { inbox(&cx, i).await }),
        TasksIntent::Timeline(i) => {
            job(move |cx| async move { crate::tasks::timeline::run(&cx, i).await })
        }
        TasksIntent::Focus(i) => job(move |cx| async move { focus(&cx, i).await }),
        TasksIntent::HandOff(h) => job(move |cx| async move {
            let at = h.check_back_at.as_deref();
            cx.commands.hand_off(&h.task_id, &h.target, at).await;
            if !h.note.is_empty() {
                let body = format!("Where I left off: {}", h.note);
                comment(
                    &cx,
                    TaskEdit::PostComment {
                        id: h.task_id,
                        body,
                    },
                )
                .await;
            }
        }),
        TasksIntent::Time(i) => time(i, args),
        TasksIntent::Template(i) => template(i),
        TasksIntent::Import(i) => import(i, args),
        TasksIntent::View(i) => view(i),
        TasksIntent::Status { project_id, intent } => status(project_id, intent),
        TasksIntent::Project(i) => project(i),
        TasksIntent::Relation(i) => relation(i),
        TasksIntent::Repeat(i) => repeat(i),
        TasksIntent::Trash(i) => job(move |cx| async move {
            match i {
                TrashIntent::Restore { kind, id, label } => {
                    cx.commands.restore_trash(kind, &id, Some(&label)).await;
                }
                // Asked first by the view's confirm; no Undo.
                TrashIntent::DeleteForever { kind, id } => {
                    cx.commands.purge_trash(kind, &id).await;
                }
            }
            read_trash(&cx).await;
        }),
        TasksIntent::Triage(i) => triage(i),
        TasksIntent::Header(HeaderIntent::ToggleFocus { id, queued }) => {
            job(move |cx| async move {
                let f = if queued {
                    FocusIntent::Remove { id }
                } else {
                    FocusIntent::LineUp { ids: vec![id] }
                };
                focus(&cx, f).await
            })
        }
        TasksIntent::Archive { project_id, answer } => {
            let choice = match answer {
                ArchiveAnswer::Cancel => return None,
                ArchiveAnswer::Keep => CloseChoice::Keep,
                ArchiveAnswer::WontDo => CloseChoice::WontDo,
                ArchiveAnswer::Move(to) => CloseChoice::Move(to),
            };
            job(move |cx| async move { cx.commands.archive_bucket(&project_id, choice).await })
        }
        TasksIntent::ToggleQueue(id) => {
            job(move |cx| async move { cx.commands.toggle_queue(&id).await })
        }
        TasksIntent::FocusOn(id) => job(move |cx| async move {
            cx.commands.focus_on_task(&id).await;
        }),
        TasksIntent::ServerSearch(query) => job(move |cx| async move {
            if let Some(ids) = cx.store.search_tasks(&query).await {
                cx.reply(Reply::ServerMatches { query, ids });
            }
        }),
        TasksIntent::FeedRequest { id, .. } => job(move |cx| async move {
            for r in crate::tasks::feed::read_all(cx.client.clone(), cx.workspace.clone(), id).await
            {
                cx.reply(r);
            }
        }),
        TasksIntent::ReadTemplates => job(move |cx| async move { read_templates(&cx).await }),
        TasksIntent::ReadTrash => job(move |cx| async move { read_trash(&cx).await }),
        TasksIntent::ReadProjectOverview {
            project_id,
            task_ids,
        } => job(move |cx| async move {
            let seconds = crate::tasks::time::project_month_seconds(&cx, project_id.clone()).await;
            let (files, partial) = crate::tasks::feed::read_project_files(
                cx.client.clone(),
                cx.workspace.clone(),
                task_ids,
            )
            .await;
            cx.reply(Reply::ProjectOverview {
                project_id,
                seconds,
                files,
                partial,
            });
        }),
        TasksIntent::ReadImports => job(move |cx| async move {
            cx.reply(Reply::PastImports(cx.commands.list_imports().await));
        }),
        // The window's own (prefs, files, the clipboard, toasts), or the views' own.
        TasksIntent::Header(_)
        | TasksIntent::Welcome(_)
        | TasksIntent::Export(_)
        | TasksIntent::AddSection { .. }
        | TasksIntent::LoadFolds { .. }
        | TasksIntent::LoadDisplay { .. }
        | TasksIntent::RememberPlace(_)
        | TasksIntent::SaveDisplay { .. }
        | TasksIntent::SaveFold { .. }
        | TasksIntent::Undo(_)
        | TasksIntent::Copy(_) => None,
    }
}

/// The bucket a capture lands in: the place's project, else my Inbox, else any Inbox.
pub fn capture_bucket(snap: &Snapshot, place: &str) -> Option<String> {
    snap.buckets
        .iter()
        .find(|b| b.id == place)
        .or_else(|| {
            snap.buckets
                .iter()
                .find(|b| b.is_system && b.owner_id == snap.user_id)
        })
        .or_else(|| snap.buckets.iter().find(|b| b.is_system))
        .map(|b| b.id.clone())
}

async fn edit_job(cx: &StoreCx, edit: TaskEdit) {
    let c = &cx.commands;
    match edit {
        TaskEdit::PostComment { .. }
        | TaskEdit::EditComment { .. }
        | TaskEdit::DeleteComment { .. } => comment(cx, edit).await,
        TaskEdit::Create {
            title,
            place,
            queue,
        } => {
            let Some(bucket_id) = capture_bucket(&cx.snapshot(), &place) else {
                return;
            };
            let fields = moduo_tasks_commands::NewTaskInput {
                bucket_id,
                title,
                parent_id: None,
            };
            crate::tasks::ops::create_captured(c, fields, queue, &place).await;
        }
        TaskEdit::CreateParsed {
            title,
            place,
            queue,
            due_day,
            scheduled_at,
            recurrence,
        } => {
            let Some(bucket_id) = capture_bucket(&cx.snapshot(), &place) else {
                return;
            };
            let fields = moduo_tasks_commands::NewTaskInput {
                bucket_id,
                title,
                parent_id: None,
            };
            let saved = crate::tasks::ops::create_captured(c, fields, queue, &place).await;
            // The words' dates and repeat follow the create.
            if let Some(t) = saved {
                let change = TaskChange {
                    recurrence: recurrence.map(Some),
                    scheduled_at: scheduled_at.map(Some),
                    ..due_change(due_day)
                };
                if change != TaskChange::default() {
                    c.patch_task(&t.id, &change).await;
                }
            }
        }
        full @ TaskEdit::CreateFull { .. } => {
            crate::tasks::ops::create_full(c, &cx.snapshot(), full).await
        }
        other => crate::tasks::ops::run_edit(c, other).await,
    }
}

/// A due day as its fields (`due_on` and the local instant `due_date`), or nothing.
fn due_change(day: Option<String>) -> TaskChange {
    let tz = jiff::tz::TimeZone::system();
    TaskChange {
        due_date: day
            .as_ref()
            .map(|d| moduo_contracts::task_rows::due_on_to_local_instant(Some(d), &tz)),
        due_on: day.map(Some),
        ..TaskChange::default()
    }
}

/// A comment op, then the thread read again; a refusal says so.
async fn comment(cx: &StoreCx, edit: TaskEdit) {
    let task = match &edit {
        TaskEdit::PostComment { id, .. } => Some(id.clone()),
        _ => None,
    };
    let done = crate::tasks::feed::comment_op(cx.client.clone(), cx.workspace.clone(), edit).await;
    if let Err(why) = done {
        cx.sink.event(
            &cx.user,
            &cx.workspace,
            StoreEvent::Toast {
                title: "Couldn’t save the comment.".into(),
                description: Some(why),
                error: true,
            },
        );
    }
    if let Some(id) = task {
        for r in crate::tasks::feed::read_all(cx.client.clone(), cx.workspace.clone(), id).await {
            cx.reply(r);
        }
    }
}

async fn inbox(cx: &StoreCx, intent: InboxIntent) {
    let snap = cx.snapshot();
    let c = &cx.commands;
    let write = |id: &str| BulkWrite {
        task_id: id.to_string(),
        ..BulkWrite::default()
    };
    match intent {
        InboxIntent::Accept { id, project_id } => {
            let w = BulkWrite {
                bucket_id: Some(project_id),
                assignee_id: Some(Some(cx.user.clone())),
                ..write(&id)
            };
            crate::tasks::ops::run_drop(c, &snap, w).await;
        }
        InboxIntent::Decline {
            id,
            note,
            hand_back: true,
        } => {
            let creator = snap
                .tasks
                .iter()
                .find(|t| t.id == id)
                .map(|t| t.creator_id.clone());
            if let Some(creator) = creator {
                let w = BulkWrite {
                    assignee_id: Some(Some(creator)),
                    ..write(&id)
                };
                crate::tasks::ops::run_drop(c, &snap, w).await;
                let body = decline_comment("a teammate", &note);
                comment(cx, TaskEdit::PostComment { id, body }).await;
            }
        }
        InboxIntent::Decline { id, .. } => {
            let w = BulkWrite {
                status: Some(StatusKey::Archived),
                ..write(&id)
            };
            crate::tasks::ops::run_drop(c, &snap, w).await;
        }
        InboxIntent::Duplicate { id, original_id } => {
            let title = snap
                .tasks
                .iter()
                .find(|t| t.id == id)
                .map(|t| t.title.clone())
                .unwrap_or_default();
            let w = BulkWrite {
                status: Some(StatusKey::Archived),
                ..write(&id)
            };
            crate::tasks::ops::run_drop(c, &snap, w).await;
            let body = duplicate_comment(&title, &[]);
            comment(
                cx,
                TaskEdit::PostComment {
                    id: original_id,
                    body,
                },
            )
            .await;
        }
        // In this person's synced preferences (`tasks::host`).
        InboxIntent::Snooze { .. } => {}
    }
}

async fn focus(cx: &StoreCx, intent: FocusIntent) {
    let c = &cx.commands;
    match intent {
        FocusIntent::Done { id } => c.mark_done(&id).await,
        FocusIntent::Skip { id } => {
            c.move_queued_to_end(&id).await;
        }
        FocusIntent::Promote { id } => {
            c.focus_on_task(&id).await;
        }
        FocusIntent::Remove { id } => {
            c.remove_from_queue(&id).await;
        }
        FocusIntent::Reorder { id, after } => {
            c.reorder_queue(&id, after.as_deref()).await;
        }
        FocusIntent::LineUp { ids } => {
            for id in ids {
                c.add_to_queue(&id, false).await;
            }
        }
        // A subtask on the Now card: the same status change the detail's checklist sends.
        FocusIntent::Check { id, done } => {
            let target = StatusTarget::Category(if done { C::Done } else { C::Todo });
            c.set_task_status(&id, target).await;
        }
        // Capture and Hand off are Focus's own surfaces; their writes arrive as other intents.
        FocusIntent::Capture | FocusIntent::HandOff { .. } => {}
    }
}

fn time(intent: TimeIntent, args: &JobArgs) -> Option<Job> {
    match intent {
        TimeIntent::Read { task_id } => {
            job(move |cx| async move { crate::tasks::time::read(&cx, task_id).await })
        }
        TimeIntent::Period(period) => {
            let project = args.report_project.clone()?;
            job(
                move |cx| async move { crate::tasks::time::read_report(&cx, project, period).await },
            )
        }
        // Saved and said by the window.
        TimeIntent::Export { .. } | TimeIntent::ExportPdf => None,
        write => {
            let open = args.time_open.clone();
            job(move |cx| async move { crate::tasks::time::write(&cx, write, open).await })
        }
    }
}

async fn read_templates(cx: &StoreCx) {
    if let Ok(list) = TemplateOps::new(&cx.client)
        .list_templates(&cx.workspace)
        .await
    {
        cx.reply(Reply::Templates(list));
    }
}

async fn read_trash(cx: &StoreCx) {
    if let Some(t) = cx.commands.list_trash().await {
        cx.reply(Reply::Trash(t));
    }
}

fn template(intent: TemplateIntent) -> Option<Job> {
    match intent {
        TemplateIntent::Open { id, kind } => job(move |cx| async move {
            let read = TemplateOps::new(&cx.client)
                .get_template(&cx.workspace, kind, &id)
                .await;
            if let Ok(Some(t)) = read {
                cx.reply(Reply::TemplateBody(t));
            }
        }),
        TemplateIntent::Share { id, kind, shared } => job(move |cx| async move {
            cx.commands.share_template(kind, &id, shared).await;
            read_templates(&cx).await;
        }),
        TemplateIntent::Delete { id, kind } => job(move |cx| async move {
            let list = TemplateOps::new(&cx.client)
                .list_templates(&cx.workspace)
                .await
                .unwrap_or_default();
            let name = list
                .iter()
                .find(|t| t.id == id)
                .map_or_else(|| "Template".into(), |t| t.name.clone());
            cx.commands.delete_template(kind, &id, &name).await;
            read_templates(&cx).await;
        }),
        TemplateIntent::SaveAs {
            kind,
            source_id,
            name,
        } => job(move |cx| async move {
            cx.commands.save_as_template(kind, &source_id, &name).await;
            read_templates(&cx).await;
        }),
        TemplateIntent::ApplyTask {
            template_id,
            title,
            project_id,
            date,
        } => job(move |cx| async move {
            let input = ApplyTaskTemplate {
                id: new_entry_id(),
                title: Some(title),
                project_id,
                section_id: None,
                date: date.map(Some),
                assignee_id: None,
            };
            cx.commands.apply_task_template(&template_id, &input).await;
        }),
        TemplateIntent::CopyProject {
            template_id,
            project_id,
            name,
            starts_on,
            keep_people,
        } => job(move |cx| async move {
            let input = ProjectCopy {
                id: new_entry_id(),
                name: Some(name),
                starts_on: Some(starts_on),
                area_id: None,
                keep_people: Some(keep_people),
            };
            let made = cx
                .commands
                .copy_project(template_id.as_deref(), project_id.as_deref(), &input)
                .await;
            // The new project opens.
            if let Some(id) = made {
                cx.pick(id);
            }
        }),
        TemplateIntent::Save { id, kind, patch } => job(move |cx| async move {
            if let Some(t) = cx.commands.save_template_edit(kind, &id, &patch).await {
                cx.reply(Reply::TemplateBody(t));
            }
            read_templates(&cx).await;
        }),
        // The Templates place's own dialogs.
        TemplateIntent::Use { .. }
        | TemplateIntent::NewProjectFromTemplate
        | TemplateIntent::Close => None,
    }
}

fn import(intent: ImportIntent, args: &JobArgs) -> Option<Job> {
    match intent {
        ImportIntent::Run { plan, people } => {
            let stop = args.import_stop.clone().unwrap_or_default();
            job(move |cx| async move { run_import(cx, plan, people, stop).await })
        }
        ImportIntent::Undo { import_id } => job(move |cx| async move {
            let said = cx.commands.undo_import(&import_id).await;
            cx.reply(Reply::ImportUndone(said));
        }),
        // The window's: the file panel, the Stop flag, the place.
        ImportIntent::PickFile
        | ImportIntent::Stop
        | ImportIntent::OpenProject(_)
        | ImportIntent::Close => None,
    }
}

/// A run: its progress, its outcome, then the toast's Undo (offered for a while) said in the
/// dialog too, so Undo is offered once. Stop asks the run to stop between tasks.
async fn run_import(
    cx: StoreCx,
    plan: moduo_tasks_core::importers::plan::ImportPlan,
    people: moduo_tasks_core::importers::run::ImportPeople,
    stop: Arc<AtomicBool>,
) {
    let progress = cx.clone();
    let (handle, run) = cx.commands.start_import(
        plan,
        people,
        Box::new(new_entry_id),
        Some(Box::new(move |done, total| {
            progress.reply(Reply::ImportProgress { done, total });
        })),
    );
    let flag = handle.stop.clone();
    let watch = tokio::task::spawn_local(async move {
        while !stop.load(Ordering::Relaxed) {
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
    cx.reply(Reply::ImportFinished { outcome, names });
    for _ in 0..1200 {
        tokio::time::sleep(Duration::from_millis(500)).await;
        let said = handle.undone.borrow().clone();
        if let Some(said) = said {
            cx.reply(Reply::ImportUndone(Some(said)));
            return;
        }
    }
}

fn view(intent: ViewIntent) -> Option<Job> {
    match intent {
        ViewIntent::Create {
            name,
            place,
            filters,
            display,
        } => job(move |cx| async move {
            let v = NewView {
                id: new_entry_id(),
                name,
                place,
                filters,
                display,
            };
            cx.commands.create_view(v).await;
        }),
        ViewIntent::Update {
            id,
            filters,
            display,
        } => job(move |cx| async move {
            cx.commands.save_view_changes(&id, filters, display).await;
        }),
        ViewIntent::Rename { id, name } => job(move |cx| async move {
            cx.commands.rename_view(&id, &name).await;
        }),
        ViewIntent::Delete { id } => job(move |cx| async move {
            cx.commands.delete_view(&id).await;
        }),
        ViewIntent::Move { id, up } => job(move |cx| async move {
            let d = if up {
                ViewDirection::Up
            } else {
                ViewDirection::Down
            };
            cx.commands.move_view(&id, d).await;
        }),
        // The page's own (`saved_views::apply_pending`).
        ViewIntent::Open { .. } | ViewIntent::Reset { .. } => None,
    }
}

fn status(project_id: Option<String>, intent: StatusIntent) -> Option<Job> {
    let op = match intent {
        StatusIntent::Create { category, name } => StatusEdit::Create {
            project_id,
            category,
            name,
        },
        StatusIntent::Rename { id, name } => StatusEdit::Update {
            id,
            patch: StatusPatch {
                name: Some(name),
                ..StatusPatch::default()
            },
        },
        StatusIntent::SetHidden { id, hidden } => StatusEdit::Update {
            id,
            patch: StatusPatch {
                hidden: Some(hidden),
                ..StatusPatch::default()
            },
        },
        StatusIntent::Move { id, after } => StatusEdit::Update {
            id,
            patch: StatusPatch {
                after: Some(after),
                ..StatusPatch::default()
            },
        },
        StatusIntent::Delete { id } => StatusEdit::Delete { id },
        StatusIntent::Close => return None,
    };
    job(move |cx| async move { cx.commands.edit_status(op).await })
}

fn project(intent: ProjectIntent) -> Option<Job> {
    match intent {
        ProjectIntent::SetState { project_id, state } => job(move |cx| async move {
            cx.commands
                .set_project_state(&project_id, state, CloseChoice::Keep)
                .await
        }),
        ProjectIntent::AddSection { project_id, name } => {
            job(move |cx| async move { cx.commands.create_section(&project_id, &name).await })
        }
        ProjectIntent::RenameSection { id, name } => {
            job(move |cx| async move { cx.commands.update_section(&id, Some(&name), false).await })
        }
        ProjectIntent::DeleteSection { id } => {
            job(move |cx| async move { cx.commands.update_section(&id, None, true).await })
        }
        // Dialogs inside Tasks.
        ProjectIntent::EditStatuses { .. } | ProjectIntent::Triage { .. } => None,
    }
}

fn relation(intent: RelationIntent) -> Option<Job> {
    let edit = match intent {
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
        // No task-to-task link port on the native side yet: the window says so.
        RelationIntent::Link { .. } => return None,
    };
    job(move |cx| async move { crate::tasks::ops::run_edit(&cx.commands, edit).await })
}

fn repeat(intent: RepeatIntent) -> Option<Job> {
    match intent {
        RepeatIntent::Set { task_id, rule } => {
            job(move |cx| async move { cx.commands.set_repeat(&task_id, rule).await })
        }
        RepeatIntent::MoveOccurrence {
            task_id,
            day,
            scope: MoveScope::ThisOne,
        } => job(move |cx| async move { cx.commands.move_occurrence(&task_id, &day).await }),
        // The whole series: its due day moves, the rule follows from it.
        RepeatIntent::MoveOccurrence {
            task_id,
            day,
            scope: MoveScope::Series,
        } => job(move |cx| async move {
            cx.commands
                .patch_task(&task_id, &due_change(Some(day)))
                .await
        }),
    }
}

fn triage(intent: TriageIntent) -> Option<Job> {
    match intent {
        TriageIntent::Reschedule { ids, days } => job(move |cx| async move {
            for id in ids {
                cx.commands.reschedule_by_days(&id, days).await;
            }
        }),
        TriageIntent::Archive { ids } => job(move |cx| async move {
            for id in ids {
                cx.commands.archive_task_status(&id).await;
            }
        }),
        TriageIntent::Ignore { ids } => job(move |cx| async move {
            for id in ids {
                cx.commands.clear_schedule(&id).await;
            }
        }),
        TriageIntent::Close => None,
    }
}
