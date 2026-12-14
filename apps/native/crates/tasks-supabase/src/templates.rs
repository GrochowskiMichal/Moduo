//! Templates and "Duplicate project…" (NT-48; `runtime.web.templates.ts` :139-310, `templates/model.ts`).
//! Templates are read on demand, never synced by the store: your own and the workspace's shared
//! ones, every write an op (`*_op_*`). An apply or a duplicate answers with every row it made, keyed
//! by store table, so the caller lands the whole copy in one step.
//!
//! The traps it exists for: argument names are `p_*` and copied from the web client; a missing
//! table or op fails loudly with the server's words; a row this build can't read is left out of a
//! list, never thrown; and a body is kept as the server sent it (the server checks every write of
//! it), so editing a name never drops a field this build doesn't know.
//!
//! Moved here from `moduo-tasks-store` (NB-2): the template shapes, `TemplateBody` and the row
//! readers stay in the store.

use moduo_contracts::vocab::TemplateKind;
use moduo_supabase::{Client, Error, Order};
use moduo_tasks_store::templates::{
    apply_task_template_fields, project_copy_fields, table_of, template_from_row,
    ApplyTaskTemplate, ProjectCopy, Template, TemplateApplied, TemplateBody, TemplatePatch,
    TemplateWithBody, LIST_CAP, TEMPLATE_COLUMNS,
};
use serde_json::{json, Map, Value};

fn first_row(data: Value) -> Value {
    match data {
        Value::Array(mut r) if !r.is_empty() => r.swap_remove(0),
        other => other,
    }
}

fn unreadable() -> Error {
    Error::Decode("The template saved, but its answer couldn't be read.".into())
}

/// The template reads and ops of one signed-in person.
pub struct TemplateOps<'a> {
    client: &'a Client,
}

impl<'a> TemplateOps<'a> {
    pub fn new(client: &'a Client) -> Self {
        Self { client }
    }

    async fn rpc(&self, f: &str, args: Value) -> Result<Value, Error> {
        self.client.rpc::<Value>(f, args).await
    }

    async fn list_kind(&self, ws: &str, kind: TemplateKind) -> Result<Vec<Template>, Error> {
        let rows: Vec<Value> = self
            .client
            .from(table_of(kind))
            .select(TEMPLATE_COLUMNS)
            .eq("workspace_id", ws)
            .is_null("deleted_at")
            .order("name", Order::Asc)
            .order("id", Order::Asc)
            .limit(LIST_CAP)
            .fetch()
            .await?;
        Ok(rows
            .iter()
            .filter_map(|r| template_from_row(r, Some(kind)))
            .collect())
    }

    /// Your templates and the workspace's shared ones: task templates, then project templates.
    pub async fn list_templates(&self, ws: &str) -> Result<Vec<Template>, Error> {
        let (mut tasks, projects) = futures::try_join!(
            self.list_kind(ws, TemplateKind::Task),
            self.list_kind(ws, TemplateKind::Project),
        )?;
        tasks.extend(projects);
        Ok(tasks)
    }

    /// One template with its body; None when it's gone or not yours to see.
    pub async fn get_template(
        &self,
        ws: &str,
        kind: TemplateKind,
        id: &str,
    ) -> Result<Option<TemplateWithBody>, Error> {
        let rows: Vec<Value> = self
            .client
            .from(table_of(kind))
            .select(&format!("{TEMPLATE_COLUMNS},body"))
            .eq("workspace_id", ws)
            .eq("id", id)
            .is_null("deleted_at")
            .limit(1)
            .fetch()
            .await?;
        Ok(rows.first().and_then(|r| with_body(r, kind)))
    }

    /// May you copy this project or task (Edit on it, D15-11)?
    pub async fn can_copy(&self, kind: TemplateKind, id: &str) -> Result<bool, Error> {
        let v = self
            .rpc(
                "templates_can_copy",
                json!({"p_kind": kind.as_str(), "p_id": id}),
            )
            .await?;
        Ok(v == Value::Bool(true))
    }

    fn save_fields(id: Option<&str>, name: Option<&str>) -> Map<String, Value> {
        let mut fields = Map::new();
        if let Some(id) = id.filter(|i| !i.is_empty()) {
            fields.insert("id".into(), json!(id));
        }
        if let Some(n) = name.map(str::trim).filter(|n| !n.is_empty()) {
            fields.insert("name".into(), json!(n));
        }
        fields
    }

    /// "Save as template" on a task: yours, not shared.
    pub async fn save_task_template(
        &self,
        ws: &str,
        task_id: &str,
        id: Option<&str>,
        name: Option<&str>,
    ) -> Result<Template, Error> {
        let args = json!({"p_workspace_id": ws, "p_task_id": task_id,
            "p_fields": Self::save_fields(id, name)});
        let data = first_row(self.rpc("task_templates_op_save", args).await?);
        template_from_row(&data, Some(TemplateKind::Task)).ok_or_else(unreadable)
    }

    /// "Save as template" on a project: yours, not shared.
    pub async fn save_project_template(
        &self,
        ws: &str,
        project_id: &str,
        id: Option<&str>,
        name: Option<&str>,
    ) -> Result<Template, Error> {
        let args = json!({"p_workspace_id": ws, "p_project_id": project_id,
            "p_fields": Self::save_fields(id, name)});
        let data = first_row(self.rpc("project_templates_op_save", args).await?);
        template_from_row(&data, Some(TemplateKind::Project)).ok_or_else(unreadable)
    }

    /// Rename, share or unshare, edit, delete or restore a template.
    pub async fn update_template(
        &self,
        ws: &str,
        kind: TemplateKind,
        id: &str,
        patch: &TemplatePatch,
    ) -> Result<TemplateWithBody, Error> {
        let args = json!({"p_workspace_id": ws, "p_kind": kind.as_str(),
            "p_template_id": id, "p_patch": patch.to_op()});
        let data = first_row(self.rpc("templates_op_update", args).await?);
        with_body(&data, kind).ok_or_else(unreadable)
    }

    /// "From template…" for a task: the task and its subtasks, in one op.
    pub async fn apply_task_template(
        &self,
        ws: &str,
        template_id: &str,
        input: &ApplyTaskTemplate,
    ) -> Result<TemplateApplied, Error> {
        let args = json!({"p_workspace_id": ws, "p_template_id": template_id,
            "p_fields": apply_task_template_fields(input)});
        Ok(TemplateApplied {
            raw: self.rpc("task_templates_op_apply", args).await?,
        })
    }

    /// "New project → From template…": the whole project, in one op.
    pub async fn apply_project_template(
        &self,
        ws: &str,
        template_id: &str,
        input: &ProjectCopy,
    ) -> Result<TemplateApplied, Error> {
        let args = json!({"p_workspace_id": ws, "p_template_id": template_id,
            "p_fields": project_copy_fields(input)});
        Ok(TemplateApplied {
            raw: self.rpc("project_templates_op_apply", args).await?,
        })
    }

    /// "Duplicate project…": its statuses, sections and open tasks, dates shifted.
    pub async fn duplicate_project(
        &self,
        ws: &str,
        project_id: &str,
        input: &ProjectCopy,
    ) -> Result<TemplateApplied, Error> {
        let args = json!({"p_workspace_id": ws, "p_project_id": project_id,
            "p_fields": project_copy_fields(input)});
        Ok(TemplateApplied {
            raw: self.rpc("projects_op_duplicate", args).await?,
        })
    }
}

fn with_body(row: &Value, kind: TemplateKind) -> Option<TemplateWithBody> {
    let template = template_from_row(row, Some(kind))?;
    let body = TemplateBody::of(row.get("body").unwrap_or(&Value::Null), template.kind);
    Some(TemplateWithBody { template, body })
}
