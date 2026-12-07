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

use moduo_contracts::vocab::{FocusRunStatus, FocusTimerMode};
use moduo_supabase::{Client, Error, Order};
use serde_json::{json, Value};

/// My run, as `focus_runs` holds it (`FocusRun`; the fields the task timer reads).
#[derive(Clone, Debug, PartialEq)]
pub struct FocusRun {
    pub id: String,
    pub workspace_id: String,
    pub user_id: String,
    pub status: FocusRunStatus,
    pub mode: FocusTimerMode,
    pub started_at: String,
    pub ended_at: Option<String>,
    /// The task the run is on.
    pub now_task_id: Option<String>,
    /// Per task: when the task's clock began, moved forward by pauses.
    pub phase_started_at: String,
    pub paused_at: Option<String>,
    pub focused_seconds: i64,
    /// The device in control, since when, and its last write.
    pub device_id: String,
    pub control_at: String,
    pub seen_at: String,
}

impl FocusRun {
    pub fn is_open(&self) -> bool {
        self.status != FocusRunStatus::Ended
    }
}

fn st(r: &Value, k: &str) -> Option<String> {
    r.get(k)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(String::from)
}

/// A `focus_runs` row → the model (`focusRunRowToModel`); a timer this build doesn't know reads
/// as Per task.
pub fn focus_run_row_to_model(r: &Value) -> Option<FocusRun> {
    let seen_at = st(r, "seen_at").unwrap_or_else(|| "1970-01-01T00:00:00.000Z".into());
    Some(FocusRun {
        id: st(r, "id")?,
        workspace_id: st(r, "workspace_id")?,
        user_id: st(r, "user_id")?,
        status: FocusRunStatus::parse(r.get("status")?.as_str()?)?,
        mode: r
            .get("mode")
            .and_then(Value::as_str)
            .and_then(FocusTimerMode::parse)
            .unwrap_or(FocusTimerMode::PerTask),
        started_at: st(r, "started_at").unwrap_or_else(|| seen_at.clone()),
        ended_at: st(r, "ended_at"),
        now_task_id: st(r, "now_task_id"),
        phase_started_at: st(r, "phase_started_at").unwrap_or_else(|| seen_at.clone()),
        paused_at: st(r, "paused_at"),
        focused_seconds: r
            .get("focused_seconds")
            .and_then(|v| v.as_i64().or_else(|| v.as_f64().map(|f| f.round() as i64)))
            .unwrap_or(0)
            .max(0),
        device_id: st(r, "device_id").unwrap_or_default(),
        control_at: st(r, "control_at").unwrap_or_else(|| seen_at.clone()),
        seen_at,
    })
}

/// The model back to a row of its fields (`focus_run_row_to_model` reads it): a device keeps the
/// run it holds this way.
pub fn focus_run_to_row(r: &FocusRun) -> Value {
    json!({
        "id": r.id, "workspace_id": r.workspace_id, "user_id": r.user_id,
        "status": r.status.as_str(), "mode": r.mode.as_str(), "started_at": r.started_at,
        "ended_at": r.ended_at, "now_task_id": r.now_task_id,
        "phase_started_at": r.phase_started_at, "paused_at": r.paused_at,
        "focused_seconds": r.focused_seconds, "device_id": r.device_id,
        "control_at": r.control_at, "seen_at": r.seen_at,
    })
}

/// One read or write of my run.
#[derive(Clone, Debug, PartialEq)]
pub enum FocusRunOp {
    /// My latest run, open or ended, in any workspace (`latestRun`).
    Latest,
    /// One run of mine by its id, open or ended (a plain read of `focus_runs`, as the web's).
    Get { run_id: String },
    /// Start a run; any open run of mine ends first (`focus_op_run_start`).
    Start {
        workspace_id: String,
        device: String,
        mode: FocusTimerMode,
        /// The first snapshot (`p_state`, the table's keys).
        state: Value,
    },
    /// Save this device's state of my run (`focus_op_run_save`).
    Save {
        run_id: String,
        device: String,
        take: bool,
        state: Value,
    },
    /// End my run from any of my devices (`focus_op_run_end`).
    End {
        run_id: String,
        device: String,
        state: Value,
    },
}

impl FocusRunOp {
    /// The op's rpc name and arguments, as the web client sends them (None: a table read).
    pub fn rpc(&self) -> Option<(&'static str, Value)> {
        Some(match self {
            FocusRunOp::Latest | FocusRunOp::Get { .. } => return None,
            FocusRunOp::Start {
                workspace_id,
                device,
                mode,
                state,
            } => (
                "focus_op_run_start",
                json!({"p_workspace_id": workspace_id, "p_device": device,
                       "p_mode": mode.as_str(), "p_state": state}),
            ),
            FocusRunOp::Save {
                run_id,
                device,
                take,
                state,
            } => (
                "focus_op_run_save",
                json!({"p_run_id": run_id, "p_device": device, "p_take": take, "p_state": state}),
            ),
            FocusRunOp::End {
                run_id,
                device,
                state,
            } => (
                "focus_op_run_end",
                json!({"p_run_id": run_id, "p_device": device, "p_state": state}),
            ),
        })
    }
}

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
