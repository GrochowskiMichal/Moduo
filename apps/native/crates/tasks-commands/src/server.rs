//! The op calls the commands make beyond the store's own (`runtime.tasks` in the web app): edits,
//! deletes, the assign and schedule ops and blocked-by edges (a drop's status op is the store's
//! server's own, `Store::server`). A trait, so the
//! tests answer it with a stateful fake; the signed-in app answers it with `ClientServer`, which
//! goes through NT-11's `TaskOps` (the one place the `p_*` argument names live).
//!
//! The trap it exists for: every answer is the server's row (snake_case), so it lands in the store
//! as any server row does, and every failure is a lost network or a refusal: the first is Offline,
//! the second says why.

use std::future::Future;

use jiff::tz::TimeZone;
use moduo_contracts::task_rows::TaskFieldPatch;
use moduo_supabase::Client;
use moduo_tasks_store::ops::TaskOps;
use moduo_tasks_store::store::ServerError;
use serde_json::Value;

use crate::rows::{relation_to_row, task_to_row};

/// The commands' op calls. Each answers the server's row(s).
pub trait CommandServer {
    /// A field-level edit; the task's row.
    fn update_task(
        &self,
        workspace_id: &str,
        task_id: &str,
        patch: &TaskFieldPatch,
    ) -> impl Future<Output = Result<Value, ServerError>>;
    /// The edit op that carries a parent's subtasks into another project (TV-D8): every row it
    /// changed, the task first.
    fn op_update_task(
        &self,
        workspace_id: &str,
        task_id: &str,
        patch: &TaskFieldPatch,
    ) -> impl Future<Output = Result<Vec<Value>, ServerError>>;
    /// Soft delete; its live subtasks move to the top level in the same op.
    fn delete_task(
        &self,
        workspace_id: &str,
        task_id: &str,
    ) -> impl Future<Output = Result<Value, ServerError>>;
    fn assign(
        &self,
        workspace_id: &str,
        task_id: &str,
        assignee_id: Option<&str>,
    ) -> impl Future<Output = Result<Value, ServerError>>;
    fn reschedule(
        &self,
        workspace_id: &str,
        task_id: &str,
        scheduled_at: &str,
    ) -> impl Future<Output = Result<Value, ServerError>>;
    fn unschedule(
        &self,
        workspace_id: &str,
        task_id: &str,
    ) -> impl Future<Output = Result<Value, ServerError>>;
    /// A blocker → blocked edge; the relation's row.
    fn create_relation(
        &self,
        workspace_id: &str,
        blocker_task_id: &str,
        blocked_task_id: &str,
    ) -> impl Future<Output = Result<Value, ServerError>>;
    fn delete_relation(
        &self,
        workspace_id: &str,
        relation_id: &str,
    ) -> impl Future<Output = Result<(), ServerError>>;
}

/// The signed-in person's op calls.
pub struct ClientServer {
    pub client: Client,
    pub user_id: String,
    /// A task's due day is read in it.
    pub tz: TimeZone,
}

impl ClientServer {
    fn ops(&self) -> TaskOps<'_> {
        TaskOps::new(&self.client, &self.user_id, self.tz.clone())
    }
}

impl CommandServer for ClientServer {
    async fn update_task(
        &self,
        ws: &str,
        task_id: &str,
        patch: &TaskFieldPatch,
    ) -> Result<Value, ServerError> {
        Ok(task_to_row(
            &self.ops().update_task(ws, task_id, patch).await?,
        ))
    }

    async fn op_update_task(
        &self,
        ws: &str,
        task_id: &str,
        patch: &TaskFieldPatch,
    ) -> Result<Vec<Value>, ServerError> {
        let rows = self.ops().op_update_task(ws, task_id, patch).await?;
        Ok(rows.iter().map(task_to_row).collect())
    }

    async fn delete_task(&self, ws: &str, task_id: &str) -> Result<Value, ServerError> {
        Ok(task_to_row(&self.ops().delete_task(ws, task_id).await?))
    }

    async fn assign(
        &self,
        ws: &str,
        task_id: &str,
        assignee_id: Option<&str>,
    ) -> Result<Value, ServerError> {
        Ok(task_to_row(
            &self.ops().assign(ws, task_id, assignee_id).await?,
        ))
    }

    async fn reschedule(
        &self,
        ws: &str,
        task_id: &str,
        scheduled_at: &str,
    ) -> Result<Value, ServerError> {
        Ok(task_to_row(
            &self
                .ops()
                .reschedule(ws, task_id, scheduled_at, None)
                .await?,
        ))
    }

    async fn unschedule(&self, ws: &str, task_id: &str) -> Result<Value, ServerError> {
        Ok(task_to_row(&self.ops().unschedule(ws, task_id).await?))
    }

    async fn create_relation(
        &self,
        ws: &str,
        blocker: &str,
        blocked: &str,
    ) -> Result<Value, ServerError> {
        Ok(relation_to_row(
            &self
                .ops()
                .create_task_relation(ws, blocker, blocked)
                .await?,
        ))
    }

    async fn delete_relation(&self, ws: &str, relation_id: &str) -> Result<(), ServerError> {
        Ok(self.ops().delete_task_relation(ws, relation_id).await?)
    }
}
