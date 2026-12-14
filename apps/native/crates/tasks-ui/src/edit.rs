//! A property change the List or the detail pane asks its owner for (NT-21); the owner runs the
//! command (`patch_task`, `set_task_status`, the tag commands). The write plan decides what a
//! change carries along (a move maps the status by category and takes the subtasks): never here.

use std::rc::Rc;

use moduo_contracts::vocab::TaskReminderKind;
use moduo_tasks_core::change::TaskChange;
use moduo_tasks_core::statuses::StatusTarget;
use moduo_ui::gpui::{App, Window};

// One edit per gesture: the size of a change is no cost worth a box.
#[allow(clippy::large_enum_variant)]
#[derive(Clone, Debug, PartialEq)]
pub enum TaskEdit {
    /// Fields of the task's own row (assignee, team, level, project, section).
    Patch {
        id: String,
        change: TaskChange,
    },
    /// A status or a category (`setTaskStatus`).
    Status {
        id: String,
        target: StatusTarget,
    },
    /// Attach or detach an existing tag.
    ToggleTag {
        id: String,
        tag_id: String,
    },
    /// Make the tag with this name and attach it (TV-T1).
    CreateTag {
        id: String,
        name: String,
    },
    /// A work session for the task (NT-23).
    AddSession {
        id: String,
        starts_at: String,
        ends_at: String,
    },
    UpdateSession {
        session_id: String,
        starts_at: String,
        ends_at: String,
    },
    RemoveSession {
        session_id: String,
    },
    /// One of my reminders: at a time, or a day or an hour before due.
    AddReminder {
        id: String,
        kind: TaskReminderKind,
        at: Option<String>,
    },
    RemoveReminder {
        reminder_id: String,
    },
    /// Bring back the reminders Backlog or Won't do paused.
    RestoreReminders {
        id: String,
    },
    /// A new subtask under `parent` (NT-24).
    AddSubtask {
        parent: String,
        title: String,
    },
    /// Nest under a task, or with None move to the top level.
    SetParent {
        id: String,
        parent: Option<String>,
    },
    /// A comment on the task (NT-26), an edit of mine, a delete.
    PostComment {
        id: String,
        body: String,
    },
    EditComment {
        comment_id: String,
        body: String,
    },
    DeleteComment {
        comment_id: String,
    },
    /// A new task in the place being looked at (NT-27), into my queue when `queue`.
    Create {
        title: String,
        place: String,
        queue: bool,
    },
    /// A capture whose words carried dates or a repeat (NT-28): created, then given them.
    CreateParsed {
        title: String,
        place: String,
        queue: bool,
        due_day: Option<String>,
        scheduled_at: Option<String>,
        recurrence: Option<serde_json::Value>,
    },
    /// Quick add's create (`TaskCapture`): the task in `place`, then the fields its pills set,
    /// its tags and its subtasks.
    CreateFull {
        title: String,
        place: String,
        change: TaskChange,
        tag_ids: Vec<String>,
        subtasks: Vec<String>,
    },
    /// The task's repeat rule, or None to stop (NT-52): a field write with Undo.
    SetRepeat {
        id: String,
        rule: Option<serde_json::Value>,
    },
    /// "Just this one": this occurrence's due day moves, the rule stays.
    MoveOccurrence {
        id: String,
        due_on: String,
    },
    /// Waiting on a typed note, and its removal.
    AddWaiting {
        id: String,
        label: String,
    },
    RemoveWaiting {
        entry_id: String,
    },
    /// A blocker → this task edge, and its removal.
    AddBlocker {
        id: String,
        blocker_id: String,
    },
    RemoveBlocker {
        id: String,
        blocker_id: String,
    },
    /// A task-to-task link (the spine's).
    Link {
        id: String,
        other_id: String,
    },
}

/// Where edits are reported.
pub type OnEdit = Rc<dyn Fn(TaskEdit, &mut Window, &mut App)>;
