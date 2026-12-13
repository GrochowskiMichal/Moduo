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

use moduo_supabase::Error;
use moduo_sync_kernel::collection::CollectionRead;
use serde_json::Value;

use crate::reads::{AccessResult, IdsResult, ReadInput, SearchResult, SyncTable};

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

/// `moduo_tasks_supabase::server_error`'s twin, for the op modules' `?` until they move to the
/// adapter (NB-2), which then removes this impl.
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
