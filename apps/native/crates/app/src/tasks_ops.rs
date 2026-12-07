//! The List's writes on the stores' thread (NT-17): a `ListIntent` becomes a Tasks command
//! (`moduo_tasks_commands`), whose toasts and Undo come back to GPUI as `StoreEvent`s.
//!
//! The traps this file exists for:
//!   - **An Undo runs once, on the stores' thread** (it reads the store when pressed): the closure
//!     stays here under an id; GPUI's toast only sends that id back (`TasksEngine::undo`).
//!   - **A command reads the store's row when it runs**, never the row the List drew: toggling
//!     looks the task up in the store's snapshot at that moment.

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use moduo_supabase::Client;
use moduo_tasks_commands::{ClientServer, Notifier, TaskCommands, Toast, Undo};
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_ui::list::ListIntent;
use tokio::sync::mpsc;

use crate::tasks_engine::StoreEvent;

/// The commands for one running store.
pub type Commands = TaskCommands<Client, ClientServer>;

/// The Undos offered and not yet pressed (or expired), by id.
#[derive(Default)]
pub struct Undos {
    next: Cell<u64>,
    waiting: RefCell<HashMap<u64, Undo>>,
}

impl Undos {
    fn keep(&self, undo: Undo) -> u64 {
        let id = self.next.get() + 1;
        self.next.set(id);
        self.waiting.borrow_mut().insert(id, undo);
        id
    }

    /// Every waiting Undo goes (sign-out).
    pub fn clear(&self) {
        self.waiting.borrow_mut().clear();
    }

    /// The Undo for this id, once.
    pub fn take(&self, id: u64) -> Option<Undo> {
        self.waiting.borrow_mut().remove(&id)
    }
}

/// The commands' toasts, sent to GPUI.
pub struct EngineNotifier {
    pub events: mpsc::UnboundedSender<StoreEvent>,
    pub undos: Rc<Undos>,
}

impl Notifier for EngineNotifier {
    fn toast(&self, toast: Toast) {
        let _ = self.events.send(StoreEvent::Toast {
            title: toast.title,
            description: toast.description,
            error: toast.error,
        });
    }

    fn action_toast(&self, label: &str, action: &str, run: Undo) {
        let id = self.undos.keep(run);
        let _ = self.events.send(StoreEvent::Action {
            id,
            label: label.to_string(),
            action: action.to_string(),
        });
    }

    fn undo_toast(&self, label: &str, undo: Undo) {
        let id = self.undos.keep(undo);
        let _ = self.events.send(StoreEvent::Undo {
            id,
            label: label.to_string(),
        });
    }
}

/// Runs one List intent through the commands.
pub async fn run(
    commands: &Commands,
    snapshot_task: Option<moduo_contracts::model::Task>,
    intent: ListIntent,
) {
    match intent {
        ListIntent::ToggleDone(_) => {
            let Some(task) = snapshot_task else { return };
            // `activateTask` (task-context-menu.tsx :37-46): Done flips back; another closed
            // task (Won't do) reopens to To do; an open one completes.
            use moduo_contracts::vocab::TaskStatusCategory as C;
            if task.category() == C::WontDo {
                let target = moduo_tasks_core::statuses::StatusTarget::Category(C::Todo);
                commands.set_task_status(&task.id, target).await;
            } else {
                commands.toggle_done(&task).await;
            }
        }
        ListIntent::Rename { id, title } => {
            let change = TaskChange {
                title: Some(title),
                ..TaskChange::default()
            };
            commands.patch_task(&id, &change).await;
        }
        ListIntent::Delete(id) => commands.delete_task(&id).await,
    }
}

/// Runs a write on the List's whole selection (NT-31): the change planned once over the tasks as
/// the store has them now, then one store write with one Undo.
pub async fn run_bulk(
    commands: &Commands,
    snap: &moduo_tasks_store::store::Snapshot,
    intent: moduo_tasks_ui::list::BulkIntent,
) {
    use moduo_tasks_core::bulk::{plan_bulk, BulkContext, BulkNames};
    use moduo_tasks_ui::list::BulkIntent;
    let (ids, change) = match intent {
        BulkIntent::Delete(ids) => {
            commands.bulk_delete(&ids).await;
            return;
        }
        BulkIntent::Change { ids, change } => (ids, change),
    };
    let tasks: Vec<_> = ids
        .iter()
        .filter_map(|id| snap.tasks.iter().find(|t| &t.id == id).cloned())
        .collect();
    let statuses = snap.statuses.clone();
    let statuses_for = move |bucket: &str| {
        statuses
            .iter()
            .filter(|s| s.project_id.as_deref() == Some(bucket))
            .cloned()
            .collect::<Vec<_>>()
    };
    let buckets = snap.buckets.clone();
    let teams = snap.teams.clone();
    let me = snap.user_id.clone();
    let names = BulkNames {
        project: Box::new(move |id| {
            buckets
                .iter()
                .find(|b| b.id == id)
                .map_or_else(|| "a project".into(), |b| b.name.clone())
        }),
        person: Box::new(move |id| {
            if id == me {
                "you".into()
            } else {
                "a member".into()
            }
        }),
        section: Box::new(|id| {
            if id.is_some() {
                "the section".into()
            } else {
                "No section".into()
            }
        }),
        team: Box::new(move |id| {
            id.and_then(|id| teams.iter().find(|t| t.id == id).map(|t| t.name.clone()))
                .unwrap_or_else(|| "No team".into())
        }),
    };
    let ctx = BulkContext {
        all: &snap.tasks,
        statuses_for: &statuses_for,
        names,
        now: moduo_ui::clock::now(),
    };
    let plan = plan_bulk(&tasks, &change, &ctx);
    let label = plan.label;
    let opts = moduo_tasks_commands::BulkWriteOptions::new(label).with_followers(plan.followers);
    commands.bulk_write(&plan.writes, opts).await;
}

/// Runs a List drop (NT-32): the drop's write with its one Undo, said the drop's way.
pub async fn run_drop(
    commands: &Commands,
    snap: &moduo_tasks_store::store::Snapshot,
    write: moduo_tasks_core::write_plan::BulkWrite,
) {
    use moduo_tasks_core::drops::{drop_label, DropNames};
    let buckets = snap.buckets.clone();
    let tasks = snap.tasks.clone();
    let statuses = snap.statuses.clone();
    let me = snap.user_id.clone();
    let names = DropNames {
        bucket_name: Box::new(move |id| {
            buckets
                .iter()
                .find(|b| b.id == id)
                .map_or_else(|| "a project".into(), |b| b.name.clone())
        }),
        assignee_name: Box::new(move |id| {
            if id == me {
                "you".into()
            } else {
                "a member".into()
            }
        }),
        task_title: Box::new(move |id| {
            tasks
                .iter()
                .find(|t| t.id == id)
                .map_or_else(|| "Untitled".into(), |t| t.title.clone())
        }),
        status_name: Box::new(move |id| {
            statuses.iter().find(|s| s.id == id).map(|s| s.name.clone())
        }),
    };
    let before = snap
        .tasks
        .iter()
        .find(|t| t.id == write.task_id)
        .and_then(|t| t.parent_id.clone());
    let label = drop_label(&write, &names, before.as_deref());
    commands.drop_task(&write, &label).await;
}

/// A drop on a rail row (NT-33): a project moves the task to its end (subtasks follow), Focus
/// queues it, My tasks assigns it to me; each with the drop's one Undo.
pub async fn run_rail_drop(
    commands: &Commands,
    snap: &moduo_tasks_store::store::Snapshot,
    action: moduo_tasks_core::drops::RailDropAction,
) {
    use moduo_tasks_core::drops::{project_move_write, RailDropAction};
    use moduo_tasks_core::write_plan::BulkWrite;
    match action {
        RailDropAction::Move { task_id, bucket_id } => {
            let Some(task) = snap.tasks.iter().find(|t| t.id == task_id) else {
                return;
            };
            let parent = task
                .parent_id
                .as_deref()
                .and_then(|p| snap.tasks.iter().find(|t| t.id == p));
            let write = project_move_write(task, &bucket_id, parent);
            let name = snap
                .buckets
                .iter()
                .find(|b| b.id == bucket_id)
                .map_or_else(|| "a project".to_string(), |b| b.name.clone());
            commands
                .drop_task(&write, &format!("Moved to {name}"))
                .await;
        }
        RailDropAction::Queue { task_id } => commands.queue_task(&task_id).await,
        RailDropAction::AssignMe { task_id, user_id } => {
            let write = BulkWrite {
                task_id,
                assignee_id: Some(Some(user_id)),
                ..BulkWrite::default()
            };
            commands.drop_task(&write, "Assigned to you").await;
        }
    }
}

/// A project edit from the rail (NT-34).
pub async fn run_rail(commands: &Commands, intent: moduo_tasks_ui::rail_view::RailIntent) {
    use moduo_tasks_commands::CloseChoice;
    use moduo_tasks_ui::rail_view::RailIntent;
    match intent {
        RailIntent::CreateProject { name } => {
            commands.create_project(&name, None).await;
        }
        RailIntent::RenameProject { id, name } => commands.rename_project(&id, &name).await,
        RailIntent::ColorProject { id, color } => {
            commands.color_project(&id, color.as_deref()).await
        }
        RailIntent::ReorderProject {
            id,
            area_id,
            area_changed,
            ..
        } => {
            if area_changed {
                commands.move_project(&id, area_id.as_deref(), None).await;
            }
        }
        RailIntent::ArchiveProject { id } => commands.archive_bucket(&id, CloseChoice::Keep).await,
        RailIntent::DeleteProject { id } => commands.delete_project(&id).await,
        RailIntent::UnarchiveProject { id } => commands.unarchive_project(&id).await,
        RailIntent::CreateArea { name } => commands.create_area(&name).await,
        RailIntent::RenameArea { id, name } => commands.update_area(&id, Some(&name), false).await,
        RailIntent::DeleteArea { id } => commands.update_area(&id, None, true).await,
        // Dialogs the app opens (`tasks_templates`); their commands come from the dialogs.
        RailIntent::DuplicateProject { .. }
        | RailIntent::NewProjectFromTemplate
        | RailIntent::Import
        | RailIntent::NewTaskIn { .. }
        | RailIntent::NewView => {}
    }
}

/// A project panel, statuses or drift triage edit (NT-35).
#[derive(Clone, Debug, PartialEq)]
pub enum StructureCmd {
    Project(moduo_tasks_ui::project_panel::ProjectIntent),
    Status {
        project_id: Option<String>,
        intent: moduo_tasks_ui::statuses_dialog::StatusIntent,
    },
    Triage(moduo_tasks_ui::drift_triage::TriageIntent),
    /// The Focus place (NT-40).
    Focus(moduo_tasks_ui::focus_view::FocusIntent),
    /// q on a row: in or out of my queue.
    ToggleQueue(String),
    /// Hand off from Focus (NT-57): waiting on, its check-back, one Undo.
    HandOff {
        id: String,
        hand_off: moduo_tasks_ui::focus_hand_off::HandOff,
    },
    /// Archive… answered (NT-57): the open tasks kept, moved or marked Won't do first.
    Archive {
        id: String,
        choice: moduo_tasks_commands::CloseChoice,
    },
    /// A Timeline band or diamond (NT-53): one write, one Undo.
    SectionDates {
        id: String,
        starts_on: Option<String>,
        ends_on: Option<String>,
        label: String,
    },
    /// A Timeline project bar (NT-53): one write, one Undo.
    ProjectDates {
        id: String,
        starts_on: Option<String>,
        target_on: Option<String>,
        label: String,
    },
}

pub async fn run_structure(commands: &Commands, cmd: StructureCmd) {
    use moduo_tasks_commands::{CloseChoice, StatusEdit};
    use moduo_tasks_store::ops::StatusPatch;
    use moduo_tasks_ui::drift_triage::TriageIntent as T;
    use moduo_tasks_ui::project_panel::ProjectIntent as P;
    use moduo_tasks_ui::statuses_dialog::StatusIntent as S;
    match cmd {
        StructureCmd::Project(P::SetState { project_id, state }) => {
            commands
                .set_project_state(&project_id, state, CloseChoice::Keep)
                .await
        }
        StructureCmd::Project(P::AddSection { project_id, name }) => {
            commands.create_section(&project_id, &name).await
        }
        StructureCmd::Project(P::RenameSection { id, name }) => {
            commands.update_section(&id, Some(&name), false).await
        }
        StructureCmd::Project(P::DeleteSection { id }) => {
            commands.update_section(&id, None, true).await
        }
        StructureCmd::Project(P::EditStatuses { .. } | P::Triage { .. }) => {}
        StructureCmd::Status { project_id, intent } => {
            let op = match intent {
                S::Create { category, name } => StatusEdit::Create {
                    project_id,
                    category,
                    name,
                },
                S::Rename { id, name } => StatusEdit::Update {
                    id,
                    patch: StatusPatch {
                        name: Some(name),
                        ..StatusPatch::default()
                    },
                },
                S::SetHidden { id, hidden } => StatusEdit::Update {
                    id,
                    patch: StatusPatch {
                        hidden: Some(hidden),
                        ..StatusPatch::default()
                    },
                },
                S::Move { id, after } => StatusEdit::Update {
                    id,
                    patch: StatusPatch {
                        after: Some(after),
                        ..StatusPatch::default()
                    },
                },
                S::Delete { id } => StatusEdit::Delete { id },
                S::Close => return,
            };
            commands.edit_status(op).await;
        }
        StructureCmd::Triage(T::Reschedule { ids, days }) => {
            for id in ids {
                commands.reschedule_by_days(&id, days).await;
            }
        }
        StructureCmd::Triage(T::Archive { ids }) => {
            for id in ids {
                commands.archive_task_status(&id).await;
            }
        }
        StructureCmd::Triage(T::Ignore { ids }) => {
            for id in ids {
                commands.clear_schedule(&id).await;
            }
        }
        StructureCmd::Triage(T::Close) => {}
        StructureCmd::ToggleQueue(id) => commands.toggle_queue(&id).await,
        StructureCmd::HandOff { id, hand_off } => {
            let at = hand_off.check_back_at.as_deref();
            commands.hand_off(&id, &hand_off.target, at).await
        }
        StructureCmd::Archive { id, choice } => commands.archive_bucket(&id, choice).await,
        StructureCmd::SectionDates {
            id,
            starts_on,
            ends_on,
            label,
        } => {
            commands
                .set_section_dates(&id, starts_on, ends_on, Some(label))
                .await
        }
        StructureCmd::ProjectDates {
            id,
            starts_on,
            target_on,
            label,
        } => {
            commands
                .set_project_dates(&id, starts_on, target_on, Some(label))
                .await
        }
        StructureCmd::Focus(intent) => {
            use moduo_tasks_ui::focus_view::FocusIntent as F;
            match intent {
                F::Done { id } => commands.mark_done(&id).await,
                F::Skip { id } => {
                    commands.move_queued_to_end(&id).await;
                }
                F::Promote { id } => {
                    commands.focus_on_task(&id).await;
                }
                F::Remove { id } => {
                    commands.remove_from_queue(&id).await;
                }
                F::Reorder { id, after } => {
                    commands.reorder_queue(&id, after.as_deref()).await;
                }
                F::LineUp { ids } => {
                    for id in ids {
                        commands.add_to_queue(&id, false).await;
                    }
                }
                // Capture and Hand off open surfaces of their own (`tasks_focus`).
                F::Capture | F::HandOff { .. } | F::Check { .. } => {}
            }
        }
    }
}

/// A store's event as a toast (GPUI side): refusals and command errors in red, Undo with its button.
pub fn show(event: StoreEvent, cx: &mut moduo_ui::gpui::App) {
    use moduo_ui::primitives::{toast, undo_toast, Toast as UiToast, ToastKind};
    match event {
        StoreEvent::Refused { title, why } => {
            toast(
                cx,
                UiToast::new(title).description(why).kind(ToastKind::Error),
            );
        }
        StoreEvent::Toast {
            title,
            description,
            error,
        } => {
            let mut t = UiToast::new(title);
            if let Some(d) = description {
                t = t.description(d);
            }
            if error {
                t = t.kind(ToastKind::Error);
            }
            toast(cx, t);
        }
        StoreEvent::Action { id, label, action } => {
            toast(
                cx,
                UiToast::new(label).action(action, move |_, cx| {
                    if let Some(engine) = crate::tasks_engine::engine(cx) {
                        engine.undo(id);
                    }
                }),
            );
        }
        StoreEvent::Undo { id, label } => {
            undo_toast(cx, label, move |_, cx| {
                if let Some(engine) = crate::tasks_engine::engine(cx) {
                    engine.undo(id);
                }
            });
        }
    }
}

/// A capture's create (NT-27): into my queue when asked, and from Focus on top of it ("New, at the
/// top of Up next", `capture-create.ts` queueTop).
pub async fn create_captured(
    commands: &Commands,
    fields: moduo_tasks_commands::NewTaskInput,
    queue: bool,
    place: &str,
) -> Option<moduo_contracts::model::Task> {
    if !queue {
        return commands.create_task(fields).await;
    }
    let saved = commands.create_queued_task(fields).await;
    if let Some(t) = saved.as_ref().filter(|_| place == "today") {
        commands.add_to_queue(&t.id, true).await;
    }
    saved
}

/// Quick add's create (`TaskEdit::CreateFull`): the task in its place's project (else my Inbox),
/// then the fields its pills set, its tags and its subtasks.
pub async fn create_full(
    commands: &Commands,
    snap: &moduo_tasks_store::store::Snapshot,
    edit: moduo_tasks_ui::edit::TaskEdit,
) {
    let moduo_tasks_ui::edit::TaskEdit::CreateFull {
        title,
        place,
        change,
        tag_ids,
        subtasks,
    } = edit
    else {
        return;
    };
    let bucket = snap
        .buckets
        .iter()
        .find(|b| b.id == place)
        .or_else(|| {
            snap.buckets
                .iter()
                .find(|b| b.is_system && b.owner_id == snap.user_id)
        })
        .or_else(|| snap.buckets.iter().find(|b| b.is_system))
        .map(|b| b.id.clone());
    let Some(bucket_id) = bucket else { return };
    let fields = moduo_tasks_commands::NewTaskInput {
        bucket_id,
        title,
        parent_id: None,
    };
    let Some(t) = create_captured(commands, fields, false, &place).await else {
        return;
    };
    if change != moduo_tasks_core::change::TaskChange::default() {
        commands.patch_task(&t.id, &change).await;
    }
    for tag_id in tag_ids {
        commands.toggle_task_tag(&t.id, &tag_id).await;
    }
    for sub in subtasks {
        commands.add_subtask(&t.id, &sub).await;
    }
}

/// Runs one property edit through the commands (NT-21).
pub async fn run_edit(commands: &Commands, edit: moduo_tasks_ui::edit::TaskEdit) {
    use moduo_tasks_ui::edit::TaskEdit;
    match edit {
        TaskEdit::Patch { id, change } => commands.patch_task(&id, &change).await,
        TaskEdit::Status { id, target } => commands.set_task_status(&id, target).await,
        TaskEdit::ToggleTag { id, tag_id } => commands.toggle_task_tag(&id, &tag_id).await,
        TaskEdit::CreateTag { id, name } => commands.create_tag_for_task(&name, &id).await,
        TaskEdit::AddSession {
            id,
            starts_at,
            ends_at,
        } => commands.add_session(&id, &starts_at, &ends_at).await,
        TaskEdit::UpdateSession {
            session_id,
            starts_at,
            ends_at,
        } => {
            commands
                .update_session(&session_id, &starts_at, &ends_at)
                .await
        }
        TaskEdit::RemoveSession { session_id } => commands.remove_session(&session_id).await,
        TaskEdit::AddReminder { id, kind, at } => {
            commands.add_reminder(&id, kind, at.as_deref()).await
        }
        TaskEdit::RemoveReminder { reminder_id } => commands.remove_reminder(&reminder_id).await,
        TaskEdit::RestoreReminders { id } => commands.restore_reminders(&id).await,
        TaskEdit::AddSubtask { parent, title } => commands.add_subtask(&parent, &title).await,
        TaskEdit::SetParent { id, parent } => {
            commands.set_task_parent(&id, parent.as_deref()).await
        }
        TaskEdit::SetRepeat { id, rule } => commands.set_repeat(&id, rule).await,
        TaskEdit::MoveOccurrence { id, due_on } => commands.move_occurrence(&id, &due_on).await,
        TaskEdit::AddWaiting { id, label } => commands.add_waiting(&id, &label).await,
        TaskEdit::RemoveWaiting { entry_id } => commands.remove_waiting(&entry_id).await,
        TaskEdit::AddBlocker { id, blocker_id } => commands.add_blocker(&id, &blocker_id).await,
        TaskEdit::RemoveBlocker { id, blocker_id } => {
            commands.remove_blocker(&id, &blocker_id).await
        }
        // No task-to-task link port on the native side yet: `send_edit` says so before here.
        TaskEdit::Link { .. } => {}
        // Comments go straight to the server from the app (`tasks_feed`), never through the store.
        TaskEdit::PostComment { .. }
        | TaskEdit::EditComment { .. }
        | TaskEdit::DeleteComment { .. } => {}
        // A capture is placed by the engine, which knows the place's project (`tasks_engine`).
        TaskEdit::Create { .. } | TaskEdit::CreateParsed { .. } | TaskEdit::CreateFull { .. } => {}
    }
}
