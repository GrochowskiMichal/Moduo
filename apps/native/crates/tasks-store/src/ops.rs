//! The Tasks op calls' shapes (NT-11, `runtime.web.tasks.ts`): a status edit, what deleting a
//! status did, a catch-up item and a repeat's cycle. The calls themselves (the `p_*` names, the
//! server functions and table writes) live in the adapter, `moduo_tasks_supabase::ops` (NB-2).

use serde_json::Value;

/// A status edit (\`project_statuses_op_update\`'s \`p_patch\`): only the set fields go.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct StatusPatch {
    pub name: Option<String>,
    pub hidden: Option<bool>,
    /// \`Some(None)\`: first in its category.
    pub after: Option<Option<String>>,
}

/// What deleting a status did: its tasks moved to \`moved_to\`.
#[derive(Clone, Debug, PartialEq)]
pub struct StatusDeleted {
    pub moved: i64,
    pub moved_to: Option<String>,
    pub moved_to_name: Option<String>,
}

/// One item of \`tasks_op_catch_up\` (\`TasksCatchUpItem\`).
#[derive(Clone, Debug, PartialEq)]
pub struct CatchUpItem {
    pub task_id: String,
    pub kind: String,
    pub status: Option<String>,
    pub scheduled_at: Option<String>,
    /// \`None\` leaves the key out, as the web's \`undefined\` does.
    pub recurrence: Option<Value>,
    pub clear_commit: bool,
}

/// A repeat's cycle (\`TaskCycle\`, \`taskCyclesFromJson\`).
#[derive(Clone, Debug, PartialEq)]
pub struct TaskCycle {
    /// \`done\` or \`skipped\`.
    pub kind: String,
    pub at: String,
    pub cycle: Option<String>,
    pub by: Option<String>,
    pub my_seconds: f64,
}
