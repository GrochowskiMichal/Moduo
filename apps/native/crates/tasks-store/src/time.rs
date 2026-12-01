//! Tracked time (TV-D3, TV-D14; `runtime.web.tasks.ts` trackTime, listTimeTotals,
//! listMyTimeEntries, timeReport): every time write goes through `tasks_op_track_time`, and the
//! reads are `tasks_time_totals`, your own `task_time_entries` and `tasks_time_report`.
//!
//! The traps this file exists for:
//!   - **Argument names are `p_*` and copied from the web client**; TV-D14's extras (`p_on`,
//!     `p_note`, `p_run_id`, `p_reason`) are sent only when used, so an older database still
//!     takes every older save (PostgREST matches a function by the names sent).
//!   - **An Undo or a remove sends no seconds**: the server knows the entry's length.
//!   - **A missing op fails loudly**: nothing ever writes the old `time_spent_seconds` column.
//!   - **A "gone" answer has no totals** (None), so the caller puts the shown total back.
//!   - A row this build can't read is left out of a list, never thrown.

use moduo_contracts::vocab::{TaskTimeAction, TaskTimeEntryKind, TaskTimeStatus};
use moduo_supabase::{Client, Error, Order};
use serde_json::{json, Map, Value};

/// Your own entries on one task, newest first, at most this many.
pub const MY_TIME_ENTRIES_CAP: usize = 200;
/// The most rows one report reads.
/// One read's rows: PostgREST stops at `max_rows` (1,000, `supabase/config.toml`), so a full page
/// means there may be more, and the report says so (`truncated`).
pub const TIME_REPORT_CAP: usize = 1_000;
const ENTRY_COLUMNS: &str =
    "id, task_id, kind, seconds, started_at, ended_at, entry_on, note, reason, run_id, created_at";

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

fn rows(data: Value) -> Vec<Value> {
    match data {
        Value::Array(r) => r,
        Value::Null => vec![],
        one => vec![one],
    }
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

fn known<T>(data: Value, map: impl Fn(&Value) -> Option<T>) -> Vec<T> {
    rows(data).iter().filter_map(map).collect()
}

/// The time ops of one signed-in person.
pub struct TimeOps<'a> {
    client: &'a Client,
}

impl<'a> TimeOps<'a> {
    pub fn new(client: &'a Client) -> Self {
        Self { client }
    }

    /// One time write (`tasks_op_track_time`). The client's own request timeout bounds a hung one.
    pub async fn track_time(&self, input: &TrackTimeInput) -> Result<TaskTimeResult, Error> {
        let data = self
            .client
            .rpc::<Value>("tasks_op_track_time", input.to_args())
            .await?;
        let row = rows(data).into_iter().next().unwrap_or(Value::Null);
        time_answer_to_model(&row)
            .ok_or_else(|| Error::Decode("The time answer couldn't be read.".into()))
    }

    /// Each task's total and the caller's share (`tasks_time_totals`); `since` adds my share since.
    pub async fn time_totals(
        &self,
        workspace_id: &str,
        since: Option<&str>,
    ) -> Result<Vec<TaskTimeTotals>, Error> {
        let args = json!({"p_workspace_id": workspace_id, "p_since": since});
        let data = self.client.rpc::<Value>("tasks_time_totals", args).await?;
        Ok(known(data, time_totals_row_to_model))
    }

    /// Your own entries on a task, newest first (RLS answers only yours; never a legacy one).
    pub async fn time_entries(
        &self,
        workspace_id: &str,
        task_id: &str,
    ) -> Result<Vec<TaskTimeEntry>, Error> {
        let data: Vec<Value> = self
            .client
            .from("task_time_entries")
            .select(ENTRY_COLUMNS)
            .eq("workspace_id", workspace_id)
            .eq("task_id", task_id)
            .neq("kind", "legacy")
            .order("created_at", Order::Desc)
            .order("id", Order::Asc)
            .limit(MY_TIME_ENTRIES_CAP)
            .fetch()
            .await?;
        Ok(data.iter().filter_map(time_entry_row_to_model).collect())
    }

    /// The report (`tasks_time_report`), up to `TIME_REPORT_CAP` rows in one read.
    pub async fn time_report(&self, q: &TimeReportQuery) -> Result<TimeReport, Error> {
        let args = json!({
            "p_workspace_id": q.workspace_id,
            "p_from": q.from,
            "p_to": q.to,
            "p_project_ids": q.project_ids,
            "p_client_contact_id": q.client_contact_id,
            "p_zone": q.zone,
            "p_limit": TIME_REPORT_CAP,
        });
        let raw = rows(self.client.rpc::<Value>("tasks_time_report", args).await?);
        let truncated = raw.len() >= TIME_REPORT_CAP;
        Ok(TimeReport {
            rows: raw.iter().filter_map(time_report_row_to_model).collect(),
            truncated,
        })
    }
}
