//! Tracked time (TV-D3, TV-D14; `runtime.web.tasks.ts` trackTime, listTimeTotals,
//! listMyTimeEntries, timeReport): every time write goes through `tasks_op_track_time`, and the
//! reads are `tasks_time_totals`, your own `task_time_entries` and `tasks_time_report`.
//!
//! The traps this file exists for:
//!   - **Argument names are `p_*` and copied from the web client** (built by the store's
//!     `TrackTimeInput::to_args`); TV-D14's extras (`p_on`,
//!     `p_note`, `p_run_id`, `p_reason`) are sent only when used, so an older database still
//!     takes every older save (PostgREST matches a function by the names sent).
//!   - **An Undo or a remove sends no seconds**: the server knows the entry's length.
//!   - **A missing op fails loudly**: nothing ever writes the old `time_spent_seconds` column.
//!   - **A "gone" answer has no totals** (None), so the caller puts the shown total back.
//!   - A row this build can't read is left out of a list, never thrown.
//!
//! Moved here from `moduo-tasks-store` (NB-2): the time shapes, caps and row readers stay in the
//! store.

use moduo_supabase::{Client, Error, Order};
use moduo_tasks_store::time::{
    time_answer_to_model, time_entry_row_to_model, time_report_row_to_model,
    time_totals_row_to_model, TaskTimeEntry, TaskTimeResult, TaskTimeTotals, TimeReport,
    TimeReportQuery, TrackTimeInput, MY_TIME_ENTRIES_CAP, TIME_REPORT_CAP,
};
use serde_json::{json, Value};

const ENTRY_COLUMNS: &str =
    "id, task_id, kind, seconds, started_at, ended_at, entry_on, note, reason, run_id, created_at";

fn rows(data: Value) -> Vec<Value> {
    match data {
        Value::Array(r) => r,
        Value::Null => vec![],
        one => vec![one],
    }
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
