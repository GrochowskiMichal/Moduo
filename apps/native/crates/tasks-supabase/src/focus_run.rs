//! Focus runs (TV-F6; `runtime.focus.web.ts`, `features/focus/run-model.ts`): my Focus session's
//! shared record in `focus_runs`. The task timer starts, saves and ends one through the web app's
//! `focus_op_run_start`, `focus_op_run_save` and `focus_op_run_end`, and reads my latest run
//! straight from the table (RLS answers only my own runs), so web and native share one timer.
//!
//! The traps this file exists for:
//!   - **Argument names are the web client's** (`p_workspace_id`, `p_device`, `p_mode`,
//!     `p_take`, `p_run_id`, `p_state`); the state's keys are the table's (`now_task_id`).
//!   - **A device id is 8 to 64 letters, digits, `-` or `_`**: the ops refuse anything else.
//!   - **A save from a device not in control changes nothing** unless it takes the run.
//!   - A row this build can't read is no run (None), never a panic.
//!   - **An end writes the ending device** (and `control_at` when that device differs): an ended
//!     row naming this device says who ended it, not whose clock ran.
//!
//! Moved here from `moduo-tasks-store` (NB-2): `FocusRun`, `FocusRunOp` (with its rpc names) and
//! the row reader stay in the store.

use moduo_supabase::{Client, Error, Order};
use moduo_tasks_store::focus_run::{focus_run_row_to_model, FocusRun, FocusRunOp};
use serde_json::Value;

fn first(data: Value) -> Option<FocusRun> {
    match data {
        Value::Array(rows) => rows.first().and_then(focus_run_row_to_model),
        Value::Null => None,
        one => focus_run_row_to_model(&one),
    }
}

/// The run ops of one signed-in person.
pub struct FocusRunOps<'a> {
    client: &'a Client,
}

impl<'a> FocusRunOps<'a> {
    pub fn new(client: &'a Client) -> Self {
        Self { client }
    }

    /// One op; the run as the server holds it after it (None: no run).
    pub async fn run(&self, op: &FocusRunOp) -> Result<Option<FocusRun>, Error> {
        match op.rpc() {
            Some((f, args)) => Ok(first(self.client.rpc::<Value>(f, args).await?)),
            None => {
                let query = self.client.from("focus_runs").select("*");
                let query = match op {
                    FocusRunOp::Get { run_id } => query.eq("id", run_id),
                    _ => query
                        .order("started_at", Order::Desc)
                        .order("id", Order::Asc),
                };
                let rows: Vec<Value> = query.limit(1).fetch().await?;
                Ok(rows.first().and_then(focus_run_row_to_model))
            }
        }
    }
}
