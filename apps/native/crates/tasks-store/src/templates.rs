//! Templates and "Duplicate project…" (NT-48; `runtime.web.templates.ts` :139-310, `templates/model.ts`).
//! Templates are read on demand, never synced by the store: your own and the workspace's shared
//! ones, every write an op (`*_op_*`). An apply or a duplicate answers with every row it made, keyed
//! by store table, so the caller lands the whole copy in one step.
//!
//! The traps it exists for: argument names are `p_*` and copied from the web client; a missing
//! table or op fails loudly with the server's words; a row this build can't read is left out of a
//! list, never thrown; and a body is kept as the server sent it (the server checks every write of
//! it), so editing a name never drops a field this build doesn't know.

use moduo_contracts::vocab::TemplateKind;
use moduo_supabase::{Client, Error, Order};
use serde_json::{json, Map, Value};

/// The columns a list reads (no body).
pub const TEMPLATE_COLUMNS: &str =
    "id,workspace_id,owner_id,name,shared,private_source,shareable,summary,created_at,updated_at,deleted_at";
/// Each list's ceiling.
pub const LIST_CAP: usize = 500;

pub fn table_of(kind: TemplateKind) -> &'static str {
    match kind {
        TemplateKind::Task => "task_templates",
        TemplateKind::Project => "project_templates",
    }
}

/// What a list shows without reading a body (`templates__summary`).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TemplateFacts {
    pub tasks: i64,
    pub top: i64,
    pub sections: i64,
    pub dated: bool,
    pub people: bool,
    /// "due" or "start".
    pub anchor: Option<String>,
    pub title: Option<String>,
    pub project: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Template {
    pub id: String,
    pub kind: TemplateKind,
    pub workspace_id: String,
    pub owner_id: String,
    pub name: String,
    pub shared: bool,
    pub private_source: bool,
    pub shareable: bool,
    pub facts: TemplateFacts,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
}

fn s(v: Option<&Value>) -> Option<String> {
    v.and_then(Value::as_str).map(str::to_string)
}

fn int(v: Option<&Value>) -> Option<i64> {
    v.and_then(|v| {
        v.as_i64().or_else(|| {
            v.as_f64()
                .filter(|f| f.is_finite())
                .map(|f| f.trunc() as i64)
        })
    })
}

fn yes(v: Option<&Value>) -> bool {
    v.and_then(Value::as_bool).unwrap_or(false)
}

pub fn template_facts_of(raw: &Value) -> TemplateFacts {
    let anchor = s(raw.get("anchor")).filter(|a| a == "due" || a == "start");
    TemplateFacts {
        tasks: int(raw.get("tasks")).unwrap_or(0),
        top: int(raw.get("top")).unwrap_or(0),
        sections: int(raw.get("sections")).unwrap_or(0),
        dated: yes(raw.get("dated")),
        people: yes(raw.get("people")),
        anchor,
        title: s(raw.get("title")),
        project: s(raw.get("project")),
    }
}

/// A template row (either table) as the app holds it; None when unreadable.
pub fn template_from_row(raw: &Value, hint: Option<TemplateKind>) -> Option<Template> {
    let kind = raw
        .get("kind")
        .and_then(Value::as_str)
        .and_then(TemplateKind::parse)
        .or(hint)?;
    Some(Template {
        id: s(raw.get("id"))?,
        kind,
        workspace_id: s(raw.get("workspace_id"))?,
        owner_id: s(raw.get("owner_id"))?,
        name: s(raw.get("name"))?,
        shared: yes(raw.get("shared")),
        private_source: yes(raw.get("private_source")),
        shareable: yes(raw.get("shareable")),
        facts: template_facts_of(raw.get("summary").unwrap_or(&Value::Null)),
        created_at: s(raw.get("created_at")).unwrap_or_default(),
        updated_at: s(raw.get("updated_at")).unwrap_or_default(),
        deleted_at: s(raw.get("deleted_at")),
    })
}

/// One task line of a body, as the editor shows it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TemplateTaskLine {
    pub index: usize,
    pub title: String,
    pub parent: Option<usize>,
    /// Project templates: a position in the sections.
    pub section: Option<usize>,
}

/// A template's body, kept as the server sent it; the editor changes only what it touches.
#[derive(Clone, Debug, PartialEq)]
pub struct TemplateBody(pub Value);

fn arr<'a>(o: &'a mut Map<String, Value>, key: &str) -> &'a mut Vec<Value> {
    let v = o.entry(key.to_string()).or_insert_with(|| json!([]));
    if !v.is_array() {
        *v = json!([]);
    }
    v.as_array_mut().expect("an array")
}

fn pos(v: Option<&Value>) -> Option<usize> {
    int(v).and_then(|n| usize::try_from(n).ok())
}

impl TemplateBody {
    /// A body as the app edits it: `v`, `kind`, `tasks` and `relations` always there.
    pub fn of(raw: &Value, kind: TemplateKind) -> Self {
        let mut o = raw.as_object().cloned().unwrap_or_default();
        o.insert("v".into(), json!(1));
        o.insert("kind".into(), json!(kind.as_str()));
        arr(&mut o, "tasks");
        arr(&mut o, "relations");
        match kind {
            TemplateKind::Task => {
                let anchor = if o.get("anchor").and_then(Value::as_str) == Some("due") {
                    "due"
                } else {
                    "start"
                };
                o.insert("anchor".into(), json!(anchor));
            }
            TemplateKind::Project => {
                arr(&mut o, "statuses");
                arr(&mut o, "sections");
            }
        }
        Self(Value::Object(o))
    }

    fn obj(&mut self) -> &mut Map<String, Value> {
        if !self.0.is_object() {
            self.0 = json!({});
        }
        self.0.as_object_mut().expect("an object")
    }

    pub fn kind(&self) -> TemplateKind {
        match self.0.get("kind").and_then(Value::as_str) {
            Some("project") => TemplateKind::Project,
            _ => TemplateKind::Task,
        }
    }

    /// "due" when a task template's dates count from its due date, else "start".
    pub fn anchor(&self) -> &str {
        match self.0.get("anchor").and_then(Value::as_str) {
            Some("due") if self.kind() == TemplateKind::Task => "due",
            _ => "start",
        }
    }

    fn raw_tasks(&self) -> &[Value] {
        self.0
            .get("tasks")
            .and_then(Value::as_array)
            .map_or(&[], Vec::as_slice)
    }

    pub fn tasks(&self) -> Vec<TemplateTaskLine> {
        self.raw_tasks()
            .iter()
            .enumerate()
            .map(|(index, t)| TemplateTaskLine {
                index,
                title: s(t.get("title")).unwrap_or_default(),
                parent: pos(t.get("parent")),
                section: pos(t.get("section")),
            })
            .collect()
    }

    /// The tasks in outline order: each top-level task, then its subtasks.
    pub fn outline(&self) -> Vec<(TemplateTaskLine, usize)> {
        let all = self.tasks();
        let mut out = vec![];
        for t in all.iter().filter(|t| t.parent.is_none()) {
            out.push((t.clone(), 0));
            for sub in all.iter().filter(|c| c.parent == Some(t.index)) {
                out.push((sub.clone(), 1));
            }
        }
        out
    }

    pub fn set_task_title(&mut self, index: usize, title: &str) {
        if let Some(t) = arr(self.obj(), "tasks")
            .get_mut(index)
            .and_then(Value::as_object_mut)
        {
            t.insert("title".into(), json!(title));
        }
    }

    /// Add a task at the end of the top level, or as the last subtask of `parent`; positions
    /// after it move one down so a parent always comes first.
    pub fn add_task(&mut self, title: &str, parent: Option<usize>) -> usize {
        let project = self.kind() == TemplateKind::Project;
        let tasks = self.tasks();
        let at = match parent {
            None => tasks
                .iter()
                .position(|t| t.parent.is_some())
                .unwrap_or(tasks.len()),
            Some(p) => {
                tasks
                    .iter()
                    .filter(|t| t.parent == Some(p))
                    .map(|t| t.index)
                    .max()
                    .unwrap_or(p)
                    + 1
            }
        };
        let mut task = json!({
            "title": title, "description": "", "parent": parent, "position": null,
            "priority": null, "energy": null, "estimate": null, "due": null, "due_time": null,
            "assignee": null, "team": null, "tags": [], "links": [],
        });
        if project {
            task["status"] = Value::Null;
            task["section"] = Value::Null;
        }
        let shift = |i: usize| if i >= at { i + 1 } else { i };
        let o = self.obj();
        let list = arr(o, "tasks");
        for t in list.iter_mut() {
            if let Some(p) = pos(t.get("parent")) {
                t["parent"] = json!(shift(p));
            }
        }
        list.insert(at.min(list.len()), task);
        for pair in arr(o, "relations").iter_mut() {
            if let Some(p) = pair.as_array_mut() {
                for x in p.iter_mut() {
                    if let Some(n) = pos(Some(x)) {
                        *x = json!(shift(n));
                    }
                }
            }
        }
        at
    }

    /// Remove a task and its subtasks (never a task template's own task, index 0).
    pub fn remove_task(&mut self, index: usize) {
        if index >= self.raw_tasks().len() || (self.kind() == TemplateKind::Task && index == 0) {
            return;
        }
        let tasks = self.tasks();
        let gone = |i: usize| i == index || tasks[i].parent == Some(index);
        let mut map = vec![None; tasks.len()];
        let mut n = 0;
        for (i, slot) in map.iter_mut().enumerate() {
            if !gone(i) {
                *slot = Some(n);
                n += 1;
            }
        }
        let o = self.obj();
        let list = std::mem::take(arr(o, "tasks"));
        let kept: Vec<Value> = list
            .into_iter()
            .enumerate()
            .filter(|(i, _)| !gone(*i))
            .map(|(_, mut t)| {
                if let Some(p) = pos(t.get("parent")) {
                    t["parent"] = map
                        .get(p)
                        .copied()
                        .flatten()
                        .map_or(Value::Null, |x| json!(x));
                }
                t
            })
            .collect();
        o.insert("tasks".into(), Value::Array(kept));
        let rel = std::mem::take(arr(o, "relations"));
        let rel: Vec<Value> = rel
            .into_iter()
            .filter_map(|pair| {
                let a = map.get(pos(pair.get(0))?).copied().flatten()?;
                let b = map.get(pos(pair.get(1))?).copied().flatten()?;
                Some(json!([a, b]))
            })
            .collect();
        o.insert("relations".into(), Value::Array(rel));
    }

    /// Project templates: the sections' names.
    pub fn sections(&self) -> Vec<String> {
        self.0
            .get("sections")
            .and_then(Value::as_array)
            .map(|l| {
                l.iter()
                    .map(|x| s(x.get("name")).unwrap_or_default())
                    .collect()
            })
            .unwrap_or_default()
    }

    pub fn add_section(&mut self, name: &str) {
        arr(self.obj(), "sections").push(json!({"name": name, "starts": null, "ends": null}));
    }

    pub fn rename_section(&mut self, index: usize, name: &str) {
        if let Some(x) = arr(self.obj(), "sections")
            .get_mut(index)
            .and_then(Value::as_object_mut)
        {
            x.insert("name".into(), json!(name));
        }
    }

    /// Untitled tasks are left out on Save (a blank line isn't work).
    pub fn without_blank_tasks(&self) -> Self {
        let mut next = self.clone();
        for t in self.tasks().iter().rev() {
            if t.title.trim().is_empty() && !(self.kind() == TemplateKind::Task && t.index == 0) {
                next.remove_task(t.index);
            }
        }
        next
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct TemplateWithBody {
    pub template: Template,
    pub body: TemplateBody,
}

/// What `templates_op_update` changes: only the keys given.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct TemplatePatch {
    pub name: Option<String>,
    pub shared: Option<bool>,
    pub body: Option<TemplateBody>,
    /// true deletes (Undo-able for 30 days), false restores.
    pub deleted: Option<bool>,
}

impl TemplatePatch {
    pub fn to_op(&self) -> Map<String, Value> {
        let mut out = Map::new();
        if let Some(n) = &self.name {
            out.insert("name".into(), json!(n));
        }
        if let Some(v) = self.shared {
            out.insert("shared".into(), json!(v));
        }
        if let Some(b) = &self.body {
            out.insert("body".into(), b.0.clone());
        }
        if let Some(v) = self.deleted {
            out.insert("deleted".into(), json!(v));
        }
        out
    }
}

/// "From template…" for a task. `None` = omitted (the template's); `Some(None)` = null.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ApplyTaskTemplate {
    /// The new task's id, minted by the app: a resend makes nothing twice.
    pub id: String,
    pub title: Option<String>,
    /// Omitted = the template's project when you can add tasks there; null = your Inbox.
    pub project_id: Option<Option<String>>,
    pub section_id: Option<Option<String>>,
    /// YYYY-MM-DD the offsets count from; null or omitted = no dates.
    pub date: Option<Option<String>>,
    pub assignee_id: Option<Option<String>>,
}

fn opt(v: &Option<String>) -> Value {
    v.clone().map_or(Value::Null, Value::String)
}

pub fn apply_task_template_fields(i: &ApplyTaskTemplate) -> Map<String, Value> {
    let mut out = Map::new();
    out.insert("id".into(), json!(i.id));
    if let Some(t) = i.title.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
        out.insert("title".into(), json!(t));
    }
    if let Some(p) = &i.project_id {
        out.insert("project_id".into(), opt(p));
        let section = if p.is_some() {
            i.section_id.clone().flatten()
        } else {
            None
        };
        out.insert("section_id".into(), opt(&section));
    }
    if let Some(d) = &i.date {
        out.insert("date".into(), opt(d));
    }
    if let Some(a) = &i.assignee_id {
        out.insert("assignee_id".into(), opt(a));
    }
    out
}

/// A project copy: "New project → From template…" or "Duplicate project…".
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ProjectCopy {
    /// The new project's id, minted by the app.
    pub id: String,
    pub name: Option<String>,
    /// YYYY-MM-DD the copy starts on; null = no dates.
    pub starts_on: Option<Option<String>>,
    pub area_id: Option<Option<String>>,
    /// Keep who's assigned. The server's default is true.
    pub keep_people: Option<bool>,
}

pub fn project_copy_fields(i: &ProjectCopy) -> Map<String, Value> {
    let mut out = Map::new();
    out.insert("id".into(), json!(i.id));
    if let Some(n) = i.name.as_deref().map(str::trim).filter(|n| !n.is_empty()) {
        out.insert("name".into(), json!(n));
    }
    if let Some(d) = &i.starts_on {
        out.insert("starts_on".into(), opt(d));
    }
    if let Some(a) = &i.area_id {
        out.insert("area_id".into(), opt(a));
    }
    if let Some(k) = i.keep_people {
        out.insert("keep_people".into(), json!(k));
    }
    out
}

/// Everything an apply or a duplicate made: raw rows per store table.
#[derive(Clone, Debug, PartialEq)]
pub struct TemplateApplied {
    pub raw: Value,
}

impl TemplateApplied {
    /// One table's rows: "buckets", "statuses", "sections", "tasks", "tagLinks" or "relations".
    pub fn rows(&self, key: &str) -> Vec<Value> {
        self.raw
            .get(key)
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default()
    }

    /// The id `minted` for the new root (a task or a project) as the answer has it: the row whose id
    /// equals it, else the minted id itself (the op made it with that id).
    pub fn root_id(&self, key: &str, minted: &str) -> String {
        self.rows(key)
            .iter()
            .find_map(|r| s(r.get("id")).filter(|id| id == minted))
            .unwrap_or_else(|| minted.to_string())
    }

    /// The new task's id: the minted root, never just the first row.
    pub fn task_id(&self, minted: &str) -> String {
        self.root_id("tasks", minted)
    }

    /// The new project's id.
    pub fn project_id(&self, minted: &str) -> String {
        self.root_id("buckets", minted)
    }

    /// The name of the bucket the answer made with `minted`, when it has one.
    pub fn project_name(&self, minted: &str) -> Option<String> {
        self.rows("buckets")
            .iter()
            .find(|r| r.get("id").and_then(Value::as_str) == Some(minted))
            .and_then(|r| s(r.get("name")))
    }
}

/// "Season 1" → "Season 1 (copy)", at most 120 characters.
pub fn copy_name(name: &str) -> String {
    let trimmed = name.trim();
    let out = format!("{trimmed} (copy)");
    if out.chars().count() <= 120 {
        return out;
    }
    let cut: String = trimmed.chars().take(113).collect();
    format!("{} (copy)", cut.trim_end())
}

fn plural(n: i64, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

/// What a template holds, in a few words: "12 tasks · 3 sections".
pub fn template_size(t: &Template) -> String {
    match t.kind {
        TemplateKind::Task => {
            let subs = (t.facts.tasks - 1).max(0);
            if subs == 0 {
                "No subtasks".into()
            } else {
                plural(subs, "subtask", "subtasks")
            }
        }
        TemplateKind::Project => {
            let mut p = plural(t.facts.tasks, "task", "tasks");
            if t.facts.sections > 0 {
                p.push_str(" · ");
                p.push_str(&plural(t.facts.sections, "section", "sections"));
            }
            p
        }
    }
}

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
