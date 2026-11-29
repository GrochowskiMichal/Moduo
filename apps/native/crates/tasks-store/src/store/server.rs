//! What the store asks of the server (\`runtime.tasks\` \`syncRead\`, \`syncIds\`,
//! \`syncAccessChanges\`, \`searchTasks\`), as a trait: the signed-in client answers it through the
//! NT-5 reads, and tests answer it with a fake.
//!
//! NT-8 adds the writes the outbox sends: `tasks_op_create` (idempotent on the task's own id, so a
//! resend never makes a second row), `tasks_op_set_status` and `tasks_op_queue_add`.
//!
//! The trap it exists for: a lost network and a refusal mean different things to the store (the
//! first is Offline at once, the second keeps the copy and says it isn't up to date), so every
//! failure is one of the two. And a database before TV-D11b's migration can't read a hard-delete
//! table's changes: its delta answers whole (\`whole\`), and the copy follows it.

use std::fmt;
use std::future::Future;

use jiff::tz::TimeZone;
use moduo_contracts::task_rows::{task_create_op_input, task_row_to_model};
use moduo_supabase::{Client, Error};
use moduo_sync_kernel::collection::CollectionRead;
use serde_json::{json, Value};

use crate::reads::{
    access_changes, is_missing_column, is_missing_table, read_raw, search_tasks, sync_ids,
    AccessResult, IdsResult, ReadInput, SearchResult, SyncTable,
};

/// Why a read failed.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ServerError {
    /// The request never reached the server, or its answer never came back.
    Network,
    /// The server (or the session) said no, with what it said.
    Refused(String),
}

impl fmt::Display for ServerError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ServerError::Network => f.write_str("The connection went before this could be sent."),
            ServerError::Refused(why) => f.write_str(why),
        }
    }
}

impl std::error::Error for ServerError {}

impl From<Error> for ServerError {
    fn from(e: Error) -> Self {
        match e {
            Error::Network => ServerError::Network,
            Error::Refused { message, .. } => ServerError::Refused(message),
            other => ServerError::Refused(other.to_string()),
        }
    }
}

/// A status op (`tasks_op_set_status`): a status id or a category word.
#[derive(Clone, Debug, PartialEq)]
pub struct StatusOp {
    pub task_id: String,
    pub status: String,
    pub recurrence: Option<Value>,
    /// Where it goes in its new column (a Board drop).
    pub position: Option<String>,
}

const NO_WRITES: &str = "This server takes no writes.";

/// The reads the store makes. Every one is filtered by workspace and never retried here.
pub trait TasksServer {
    /// A table's live rows, its changes since a stamp, or the rows of some ids.
    fn read(
        &self,
        input: ReadInput,
    ) -> impl Future<Output = Result<CollectionRead<Value>, ServerError>>;
    /// Every live id of a table you can see (the access check).
    fn ids(
        &self,
        workspace_id: &str,
        table: SyncTable,
    ) -> impl Future<Output = Result<IdsResult, ServerError>>;
    /// The grant feed: \`None\` takes only its newest stamp.
    fn access_changes(
        &self,
        workspace_id: &str,
        since: Option<String>,
    ) -> impl Future<Output = Result<AccessResult, ServerError>>;
    /// Every task you can see that matches \`query\`.
    fn search(
        &self,
        workspace_id: &str,
        query: &str,
        limit: usize,
    ) -> impl Future<Output = Result<SearchResult, ServerError>>;
    /// Create a task under its own id (a server row): idempotent, a resend answers the row held.
    fn create_task(
        &self,
        _workspace_id: &str,
        _task: &Value,
    ) -> impl Future<Output = Result<Value, ServerError>> {
        async { Err(ServerError::Refused(NO_WRITES.into())) }
    }
    /// Set a task's status; answers the task's row.
    fn set_status(
        &self,
        _workspace_id: &str,
        _op: &StatusOp,
    ) -> impl Future<Output = Result<Value, ServerError>> {
        async { Err(ServerError::Refused(NO_WRITES.into())) }
    }
    /// Line a task up at the end of my queue; answers my queue's rows.
    fn queue_add(
        &self,
        _workspace_id: &str,
        _task_id: &str,
    ) -> impl Future<Output = Result<Vec<Value>, ServerError>> {
        async { Err(ServerError::Refused(NO_WRITES.into())) }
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

fn collected(raw: crate::reads::ReadResult<Value>, whole: bool) -> CollectionRead<Value> {
    CollectionRead {
        rows: raw.rows,
        deleted: raw.deleted,
        max_updated_at: raw.max_updated_at,
        truncated: raw.truncated,
        whole,
    }
}

impl TasksServer for Client {
    async fn read(&self, input: ReadInput) -> Result<CollectionRead<Value>, ServerError> {
        match read_raw(self, &input).await {
            Ok(raw) => Ok(collected(raw, false)),
            Err(e) => {
                // Before TV-D11b's migration: no tombstones, no stamps on the hard-delete tables.
                let older = input.table.source().tombstones
                    && input.since.is_some()
                    && input.ids.is_none()
                    && (is_missing_table(Some(&e), "sync_tombstones")
                        || is_missing_column(Some(&e), "updated_at"));
                if !older {
                    return Err(e.into());
                }
                let whole = ReadInput {
                    since: None,
                    ..input
                };
                Ok(collected(read_raw(self, &whole).await?, true))
            }
        }
    }

    async fn ids(&self, workspace_id: &str, table: SyncTable) -> Result<IdsResult, ServerError> {
        Ok(sync_ids(self, workspace_id, table).await?)
    }

    async fn access_changes(
        &self,
        workspace_id: &str,
        since: Option<String>,
    ) -> Result<AccessResult, ServerError> {
        Ok(access_changes(self, workspace_id, since.as_deref()).await?)
    }

    async fn search(
        &self,
        workspace_id: &str,
        query: &str,
        limit: usize,
    ) -> Result<SearchResult, ServerError> {
        Ok(search_tasks(self, workspace_id, query, limit).await?)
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
        one_row(self.rpc::<Value>("tasks_op_create", args).await?)
    }

    async fn set_status(&self, workspace_id: &str, op: &StatusOp) -> Result<Value, ServerError> {
        let args = json!({
            "p_workspace_id": workspace_id,
            "p_task_id": op.task_id,
            "p_status": op.status,
            "p_recurrence": op.recurrence,
            "p_position": op.position,
        });
        one_row(self.rpc::<Value>("tasks_op_set_status", args).await?)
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
        let data = self.rpc::<Value>("tasks_op_queue_add", args).await?;
        Ok(match data {
            Value::Array(rows) => rows,
            _ => vec![],
        })
    }
}
