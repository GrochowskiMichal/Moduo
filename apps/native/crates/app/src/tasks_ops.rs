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
        // Comments go straight to the server from the app (`tasks_feed`), never through the store.
        TaskEdit::PostComment { .. }
        | TaskEdit::EditComment { .. }
        | TaskEdit::DeleteComment { .. } => {}
        // A capture is placed by the engine, which knows the place's project (`tasks_engine`).
        TaskEdit::Create { .. } | TaskEdit::CreateParsed { .. } => {}
    }
}
