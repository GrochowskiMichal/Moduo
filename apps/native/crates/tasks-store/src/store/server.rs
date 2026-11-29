//! What the store asks of the server (\`runtime.tasks\` \`syncRead\`, \`syncIds\`,
//! \`syncAccessChanges\`, \`searchTasks\`), as a trait: the signed-in client answers it through the
//! NT-5 reads, and tests answer it with a fake.
//!
//! The trap it exists for: a lost network and a refusal mean different things to the store (the
//! first is Offline at once, the second keeps the copy and says it isn't up to date), so every
//! failure is one of the two. And a database before TV-D11b's migration can't read a hard-delete
//! table's changes: its delta answers whole (\`whole\`), and the copy follows it.

use std::fmt;
use std::future::Future;

use moduo_supabase::{Client, Error};
use moduo_sync_kernel::collection::CollectionRead;
use serde_json::Value;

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
}
