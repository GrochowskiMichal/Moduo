//! Saved views (NT-54; `runtime.web.views.ts` :57-105, `use-view-ops.ts`): save one, rename it, save
//! its Filter and Display, delete it (Undo brings it back) and move it up or down. Each is one op
//! through `ViewServer`, the one place the view ops' rpc names and `p_*` arguments live.
//!
//! The traps: a view shows at once and settles with the server's row; a move answers your views
//! here, which land as they are; views are personal, so no edit right is asked for.

use std::future::Future;

use futures::FutureExt as _;
use moduo_tasks_core::views::view_scope_of;
use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{Overlay, ServerError, TasksServer};
use serde_json::{json, Value};

use crate::{ClientServer, CommandServer, TaskCommands};

/// A move of one of your views.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ViewDirection {
    Up,
    Down,
}

impl ViewDirection {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Up => "up",
            Self::Down => "down",
        }
    }
}

/// One view op, as the web app sends it.
#[derive(Clone, Debug, PartialEq)]
pub enum ViewOp {
    /// `task_views_op_create`: the view's fields.
    Create { fields: Value },
    /// `task_views_op_update`: name, filters, display, shared, deleted.
    Update { view_id: String, patch: Value },
    /// `task_views_op_move`.
    Move {
        view_id: String,
        direction: ViewDirection,
    },
}

impl ViewOp {
    /// The rpc and its arguments.
    pub fn rpc(&self, ws: &str) -> (&'static str, Value) {
        match self {
            Self::Create { fields } => (
                "task_views_op_create",
                json!({"p_workspace_id": ws, "p_fields": fields}),
            ),
            Self::Update { view_id, patch } => (
                "task_views_op_update",
                json!({"p_workspace_id": ws, "p_view_id": view_id, "p_patch": patch}),
            ),
            Self::Move { view_id, direction } => (
                "task_views_op_move",
                json!({"p_workspace_id": ws, "p_view_id": view_id, "p_direction": direction.as_str()}),
            ),
        }
    }
}

/// The view ops (a trait of their own, so `CommandServer` stays as it is).
pub trait ViewServer {
    fn view_op(&self, ws: &str, op: ViewOp) -> impl Future<Output = Result<Value, ServerError>>;
}

impl ViewServer for ClientServer {
    async fn view_op(&self, ws: &str, op: ViewOp) -> Result<Value, ServerError> {
        let (f, args) = op.rpc(ws);
        Ok(self.client.rpc::<Value>(f, args).await?)
    }
}

fn rows_of(v: Value) -> Vec<Value> {
    match v {
        Value::Array(rows) => rows,
        Value::Null => Vec::new(),
        row => vec![row],
    }
}

/// What "Save as view" saves: over this place ("all", "mine", "upcoming" or a project id).
#[derive(Clone, Debug, PartialEq)]
pub struct NewView {
    pub id: String,
    pub name: String,
    pub place: String,
    pub filters: Value,
    pub display: Value,
}

impl<S: TasksServer + 'static, C: CommandServer + ViewServer + 'static> TaskCommands<S, C> {
    /// "Save as view": yours, not shared. True when it saved.
    pub async fn create_view(&self, v: NewView) -> bool {
        let ctx = &self.0;
        let snap = ctx.store.snapshot();
        let ids: Vec<String> = snap
            .buckets
            .iter()
            .filter(|b| !b.is_system)
            .map(|b| b.id.clone())
            .collect();
        let name = v.name.trim();
        let Some((scope, project_id)) = view_scope_of(&v.place, &ids) else {
            ctx.say_error("Views can't be saved here.");
            return false;
        };
        if name.is_empty() {
            return false;
        }
        if ctx.offline() {
            ctx.say_offline();
            return false;
        }
        let position = snap
            .views
            .iter()
            .filter(|r| r.get("owner_id").and_then(Value::as_str) == Some(ctx.user_id.as_str()))
            .filter_map(|r| r.get("position").and_then(Value::as_f64))
            .fold(0.0, f64::max)
            + 1.0;
        let scope = scope.as_str();
        let now = jiff::Timestamp::now().to_string();
        let row = json!({
            "id": v.id, "workspace_id": ctx.ws, "owner_id": ctx.user_id, "name": name,
            "scope": scope, "project_id": project_id, "filters": v.filters, "display": v.display,
            "shared": false, "position": position, "seed": null, "created_at": now,
            "updated_at": now, "deleted_at": null,
        });
        let mut fields = json!({
            "id": v.id, "name": name, "scope": scope, "filters": v.filters, "display": v.display,
        });
        if scope == "project" {
            fields["project_id"] = json!(project_id);
        }
        let write = ctx
            .store
            .begin(vec![Overlay::insert(SyncTable::Views, row)]);
        match ctx.server.view_op(&ctx.ws, ViewOp::Create { fields }).await {
            Ok(saved) => {
                write.settle(vec![(SyncTable::Views, rows_of(saved))]);
                true
            }
            Err(e) => {
                write.fail();
                ctx.failed(&e, "Couldn't save the view.");
                false
            }
        }
    }

    async fn update_view(&self, id: &str, patch: Value, shown: Overlay, fallback: &str) -> bool {
        let ctx = &self.0;
        if ctx.offline() {
            ctx.say_offline();
            return false;
        }
        let write = ctx.store.begin(vec![shown]);
        let op = ViewOp::Update {
            view_id: id.into(),
            patch,
        };
        match ctx.server.view_op(&ctx.ws, op).await {
            Ok(saved) => {
                write.settle(vec![(SyncTable::Views, rows_of(saved))]);
                true
            }
            Err(e) => {
                write.fail();
                ctx.failed(&e, fallback);
                false
            }
        }
    }

    pub async fn rename_view(&self, id: &str, name: &str) -> bool {
        let name = name.trim();
        if name.is_empty() {
            return false;
        }
        let fields = json!({ "name": name });
        let shown = Overlay::patch(SyncTable::Views, id, fields.clone());
        self.update_view(id, fields, shown, "Couldn't rename the view.")
            .await
    }

    /// Save changes: the view's Filter and Display become the page's.
    pub async fn save_view_changes(&self, id: &str, filters: Value, display: Value) -> bool {
        let fields = json!({ "filters": filters, "display": display });
        let shown = Overlay::patch(SyncTable::Views, id, fields.clone());
        self.update_view(id, fields, shown, "Couldn't save the view.")
            .await
    }

    /// Delete: "“Name” deleted" with Undo (it brings the view back).
    pub async fn delete_view(&self, id: &str) -> bool {
        let name = self
            .0
            .store
            .snapshot()
            .views
            .iter()
            .find(|r| r.get("id").and_then(Value::as_str) == Some(id))
            .and_then(|r| r.get("name").and_then(Value::as_str).map(str::to_string))
            .unwrap_or_else(|| "View".into());
        let shown = Overlay::remove(SyncTable::Views, id);
        let gone = json!({ "deleted": true });
        if !self
            .update_view(id, gone, shown, "Couldn't delete the view.")
            .await
        {
            return false;
        }
        let (me, id) = (self.clone(), id.to_string());
        self.0.notifier.undo_toast(
            &format!("“{name}” deleted"),
            Box::new(move || {
                async move {
                    let back = json!({ "deleted": false });
                    let shown =
                        Overlay::patch(SyncTable::Views, &id, json!({ "deleted_at": null }));
                    me.update_view(&id, back, shown, "Couldn't bring the view back.")
                        .await;
                }
                .boxed_local()
            }),
        );
        true
    }

    /// Move one of your views a place up or down; your views here land as answered.
    pub async fn move_view(&self, id: &str, direction: ViewDirection) -> bool {
        let ctx = &self.0;
        if ctx.offline() {
            ctx.say_offline();
            return false;
        }
        let write = ctx.store.begin(vec![]);
        let op = ViewOp::Move {
            view_id: id.into(),
            direction,
        };
        match ctx.server.view_op(&ctx.ws, op).await {
            Ok(rows) => {
                write.settle(vec![(SyncTable::Views, rows_of(rows))]);
                true
            }
            Err(e) => {
                write.fail();
                ctx.failed(&e, "Couldn't move the view.");
                false
            }
        }
    }
}
