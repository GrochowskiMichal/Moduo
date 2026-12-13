//! Tracked time's shapes (TV-D3, TV-D14; `runtime.web.tasks.ts` trackTime, listTimeTotals,
//! listMyTimeEntries, timeReport): a time write, its answer, the totals, the entries and the
//! report, and the readers of their rows. A write's arguments are built here
//! (`TrackTimeInput::to_args`, the `p_*` names copied from the web client); the calls
//! (`tasks_op_track_time` and the reads) live in `moduo_tasks_supabase::time` (NB-2).

use moduo_contracts::vocab::{TaskTimeAction, TaskTimeEntryKind, TaskTimeStatus};
use serde_json::{json, Map, Value};

/// Your own entries on one task, newest first, at most this many.
pub const MY_TIME_ENTRIES_CAP: usize = 200;
/// The most rows one report reads.
/// One read's rows: PostgREST stops at `max_rows` (1,000, `supabase/config.toml`), so a full page
/// means there may be more, and the report says so (`truncated`).
pub const TIME_REPORT_CAP: usize = 1_000;

/// One write through `tasks_op_track_time` (`TrackTimeInput`).
#[derive(Clone, Debug, PartialEq)]
pub struct TrackTimeInput {
    pub workspace_id: String,
    pub task_id: String,
    pub action: TaskTimeAction,
    pub seconds: Option<f64>,
    pub ended_at: Option<String>,
    /// The client key: a resend after a lost answer counts once.
    pub key: Option<String>,
    pub entry_id: Option<String>,
    /// TV-D14: a logged entry's day (YYYY-MM-DD).
    pub on: Option<String>,
    pub note: Option<String>,
    pub run_id: Option<String>,
    pub reason: Option<String>,
}

impl TrackTimeInput {
    pub fn new(workspace_id: &str, task_id: &str, action: TaskTimeAction) -> Self {
        Self {
            workspace_id: workspace_id.into(),
            task_id: task_id.into(),
            action,
            seconds: None,
            ended_at: None,
            key: None,
            entry_id: None,
            on: None,
            note: None,
            run_id: None,
            reason: None,
        }
    }

    /// The op's arguments, as the web client sends them.
    pub fn to_args(&self) -> Value {
        let seconds = match self.action {
            TaskTimeAction::Undo | TaskTimeAction::Remove => None,
            _ => self.seconds.map(|s| s.round() as i64),
        };
        let mut out = Map::new();
        out.insert("p_workspace_id".into(), json!(self.workspace_id));
        out.insert("p_task_id".into(), json!(self.task_id));
        out.insert("p_action".into(), json!(self.action.as_str()));
        out.insert("p_seconds".into(), json!(seconds));
        out.insert("p_ended_at".into(), json!(self.ended_at));
        out.insert("p_client_key".into(), json!(self.key));
        out.insert("p_entry_id".into(), json!(self.entry_id));
        // TV-D14: sent only when used.
        let extras = [
            ("p_on", &self.on),
            ("p_note", &self.note),
            ("p_run_id", &self.run_id),
            ("p_reason", &self.reason),
        ];
        for (k, v) in extras {
            if let Some(v) = v
                .as_ref()
                .filter(|v| !(k == "p_run_id" || k == "p_reason") || !v.is_empty())
            {
                out.insert(k.into(), json!(v));
            }
        }
        Value::Object(out)
    }
}

/// What a time write answered (`TaskTimeResult`): totals are None when the task is gone.
#[derive(Clone, Debug, PartialEq)]
pub struct TaskTimeResult {
    pub status: TaskTimeStatus,
    pub task_id: String,
    pub entry_id: Option<String>,
    pub total_seconds: Option<i64>,
    pub my_seconds: Option<i64>,
    pub my_waiting_seconds: Option<i64>,
}

/// One task's total and the caller's share (`TaskTimeTotals`).
#[derive(Clone, Debug, PartialEq)]
pub struct TaskTimeTotals {
    pub task_id: String,
    pub total_seconds: i64,
    pub my_seconds: i64,
    pub my_waiting_seconds: i64,
    pub my_seconds_since: Option<i64>,
}

/// One of your own entries (`TaskTimeEntry`).
#[derive(Clone, Debug, PartialEq)]
pub struct TaskTimeEntry {
    pub id: String,
    pub task_id: String,
    pub kind: TaskTimeEntryKind,
    pub seconds: i64,
    pub started_at: Option<String>,
    pub ended_at: Option<String>,
    pub entry_on: Option<String>,
    pub note: Option<String>,
    pub reason: Option<String>,
    pub run_id: Option<String>,
    pub created_at: String,
}

/// A report's filter (`TimeReportQuery`).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TimeReportQuery {
    pub workspace_id: String,
    pub from: String,
    pub to: String,
    pub project_ids: Option<Vec<String>>,
    pub client_contact_id: Option<String>,
    pub zone: Option<String>,
}

/// One report row (`TimeReportRow`).
#[derive(Clone, Debug, PartialEq)]
pub struct TimeReportRow {
    pub entry_id: String,
    pub task_id: String,
    pub task_title: String,
    pub project_id: Option<String>,
    pub project_name: Option<String>,
    pub project_is_inbox: bool,
    pub user_id: String,
    pub is_mine: bool,
    pub day: String,
    pub seconds: i64,
    pub kind: TaskTimeEntryKind,
    pub reason: Option<String>,
    pub note: Option<String>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct TimeReport {
    pub rows: Vec<TimeReportRow>,
    /// The cap cut it short.
    pub truncated: bool,
}

fn st(r: &Value, k: &str) -> Option<String> {
    r.get(k).and_then(Value::as_str).map(String::from)
}

fn int(r: &Value, k: &str) -> Option<i64> {
    r.get(k)
        .and_then(|v| v.as_i64().or_else(|| v.as_f64().map(|f| f as i64)))
}

/// A date column's day (YYYY-MM-DD), or None.
fn day_of(v: Option<String>) -> Option<String> {
    v.filter(|s| s.len() >= 10 && s.as_bytes()[4] == b'-' && s.as_bytes()[7] == b'-')
        .map(|s| s[..10].to_string())
}

pub fn time_answer_to_model(r: &Value) -> Option<TaskTimeResult> {
    Some(TaskTimeResult {
        status: TaskTimeStatus::parse(r.get("status")?.as_str()?)?,
        task_id: st(r, "task_id")?,
        entry_id: st(r, "entry_id"),
        total_seconds: int(r, "total_seconds"),
        my_seconds: int(r, "my_seconds"),
        my_waiting_seconds: int(r, "my_waiting_seconds"),
    })
}

pub fn time_totals_row_to_model(r: &Value) -> Option<TaskTimeTotals> {
    Some(TaskTimeTotals {
        task_id: st(r, "task_id")?,
        total_seconds: int(r, "total_seconds")?,
        my_seconds: int(r, "my_seconds")?,
        my_waiting_seconds: int(r, "my_waiting_seconds")?,
        my_seconds_since: int(r, "my_seconds_since"),
    })
}

pub fn time_entry_row_to_model(r: &Value) -> Option<TaskTimeEntry> {
    Some(TaskTimeEntry {
        id: st(r, "id")?,
        task_id: st(r, "task_id")?,
        kind: TaskTimeEntryKind::parse(r.get("kind")?.as_str()?)?,
        seconds: int(r, "seconds")?,
        started_at: st(r, "started_at"),
        ended_at: st(r, "ended_at"),
        entry_on: day_of(st(r, "entry_on")),
        note: st(r, "note"),
        reason: st(r, "reason"),
        run_id: st(r, "run_id"),
        created_at: st(r, "created_at")?,
    })
}

pub fn time_report_row_to_model(r: &Value) -> Option<TimeReportRow> {
    let raw_day = st(r, "entry_day")?;
    Some(TimeReportRow {
        entry_id: st(r, "entry_id")?,
        task_id: st(r, "task_id")?,
        task_title: st(r, "task_title")?,
        project_id: st(r, "project_id"),
        project_name: st(r, "project_name"),
        project_is_inbox: r.get("project_is_inbox") == Some(&Value::Bool(true)),
        user_id: st(r, "user_id")?,
        is_mine: r.get("is_mine")?.as_bool()?,
        day: day_of(Some(raw_day.clone())).unwrap_or(raw_day),
        seconds: int(r, "seconds")?,
        kind: TaskTimeEntryKind::parse(r.get("kind")?.as_str()?)?,
        reason: st(r, "reason"),
        note: st(r, "note"),
    })
}
