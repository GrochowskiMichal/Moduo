//! `SupabaseTasks`: the store's port (`TasksServer`) answered by the signed-in Supabase client; its
//! commands' ports (`CommandServer`, `ViewServer`) are in `commands.rs`.
//! It wraps the client because Rust's orphan rule forbids implementing the store's trait for
//! `moduo_supabase::Client` here, and it maps a client error with a function for the same reason.
//!
//! The trap it exists for: a lost network and a refusal mean different things to the store (the
//! first is Offline at once, the second keeps the copy and says it isn't up to date), so every
//! failure is one of the two. And a database before TV-D11b's migration can't read a hard-delete
//! table's changes: its delta answers whole (`whole`), and the copy follows it.

use jiff::tz::TimeZone;
use moduo_contracts::task_rows::{task_create_op_input, task_row_to_model};
use moduo_supabase::{Client, Error};
use moduo_sync_kernel::collection::CollectionRead;
use moduo_tasks_store::reads::{
    AccessResult, IdsResult, ReadInput, ReadResult, SearchResult, SyncTable,
};
use moduo_tasks_store::store::{ServerError, StatusOp, TasksServer};
use serde_json::{json, Value};

use crate::reads::{
    access_changes, is_missing_column, is_missing_table, read_raw, search_tasks, sync_ids,
};

/// A client error as the store tells it apart: a lost connection is `Network`, a refusal
/// carries the server's words, anything else is a refusal with its message.
pub fn server_error(e: Error) -> ServerError {
    match e {
        Error::Network => ServerError::Network,
        Error::Refused { message, .. } => ServerError::Refused(message),
        other => ServerError::Refused(other.to_string()),
    }
}

/// The signed-in client, as the Tasks store's server and the commands' (`commands.rs`).
#[derive(Clone)]
pub struct SupabaseTasks {
    pub(crate) client: Client,
    /// The signed-in person (the commands' ops write as them).
    pub(crate) user_id: String,
    /// A task's due day is read in it.
    pub(crate) tz: TimeZone,
}

impl SupabaseTasks {
    /// The store's server alone: no person, so the commands' person-bound ops need `for_person`.
    pub fn new(client: Client) -> Self {
        Self::for_person(client, String::new(), TimeZone::system())
    }

    /// The signed-in person's server: the store's reads and the commands' op calls.
    pub fn for_person(client: Client, user_id: impl Into<String>, tz: TimeZone) -> Self {
        SupabaseTasks {
            client,
            user_id: user_id.into(),
            tz,
        }
    }
}

/// An op's one row (PostgREST answers a set-returning function as a list).
fn one_row(data: Value) -> Result<Value, ServerError> {
    let row = match data {
        Value::Array(mut rows) if !rows.is_empty() => rows.swap_remove(0),
        Value::Array(_) | Value::Null => Value::Null,
        row => row,
    };
    if row.is_null() {
        return Err(ServerError::Refused(
            "The operation returned nothing.".into(),
        ));
    }
    Ok(row)
}

fn collected(raw: ReadResult<Value>, whole: bool) -> CollectionRead<Value> {
    CollectionRead {
        rows: raw.rows,
        deleted: raw.deleted,
        max_updated_at: raw.max_updated_at,
        truncated: raw.truncated,
        whole,
    }
}

impl TasksServer for SupabaseTasks {
    async fn read(&self, input: ReadInput) -> Result<CollectionRead<Value>, ServerError> {
        match read_raw(&self.client, &input).await {
            Ok(raw) => Ok(collected(raw, false)),
            Err(e) => {
                // Before TV-D11b's migration: no tombstones, no stamps on the hard-delete tables.
                let older = input.table.source().tombstones
                    && input.since.is_some()
                    && input.ids.is_none()
                    && (is_missing_table(Some(&e), "sync_tombstones")
                        || is_missing_column(Some(&e), "updated_at"));
                if !older {
                    return Err(server_error(e));
                }
                let whole = ReadInput {
                    since: None,
                    ..input
                };
                let raw = read_raw(&self.client, &whole).await.map_err(server_error)?;
                Ok(collected(raw, true))
            }
        }
    }

    async fn ids(&self, workspace_id: &str, table: SyncTable) -> Result<IdsResult, ServerError> {
        sync_ids(&self.client, workspace_id, table)
            .await
            .map_err(server_error)
    }

    async fn access_changes(
        &self,
        workspace_id: &str,
        since: Option<String>,
    ) -> Result<AccessResult, ServerError> {
        access_changes(&self.client, workspace_id, since.as_deref())
            .await
            .map_err(server_error)
    }

    async fn search(
        &self,
        workspace_id: &str,
        query: &str,
        limit: usize,
    ) -> Result<SearchResult, ServerError> {
        search_tasks(&self.client, workspace_id, query, limit)
            .await
            .map_err(server_error)
    }

    async fn create_task(&self, workspace_id: &str, task: &Value) -> Result<Value, ServerError> {
        // The row's due day is read in this device's zone, as the person entered it.
        let tz = TimeZone::system();
        let model =
            task_row_to_model(task, &tz).map_err(|e| ServerError::Refused(e.to_string()))?;
        let args = json!({
            "p_workspace_id": workspace_id,
            "p_task": task_create_op_input(&model, &tz),
        });
        one_row(
            self.client
                .rpc::<Value>("tasks_op_create", args)
                .await
                .map_err(server_error)?,
        )
    }

    async fn set_status(&self, workspace_id: &str, op: &StatusOp) -> Result<Value, ServerError> {
        let args = json!({
            "p_workspace_id": workspace_id,
            "p_task_id": op.task_id,
            "p_status": op.status,
            "p_recurrence": op.recurrence,
            "p_position": op.position,
        });
        one_row(
            self.client
                .rpc::<Value>("tasks_op_set_status", args)
                .await
                .map_err(server_error)?,
        )
    }

    async fn queue_add(
        &self,
        workspace_id: &str,
        task_id: &str,
    ) -> Result<Vec<Value>, ServerError> {
        let args = json!({
            "p_workspace_id": workspace_id,
            "p_task_id": task_id,
            "p_at": "end",
        });
        let data = self
            .client
            .rpc::<Value>("tasks_op_queue_add", args)
            .await
            .map_err(server_error)?;
        Ok(match data {
            Value::Array(rows) => rows,
            _ => vec![],
        })
    }
}
