//! The import tests' kit: a fake `ImportApi` that records every call (`run.test.ts`'s `fakeApi`),
//! a tiny executor (the fake answers at once) and the Trello plan the run tests write.

#![allow(dead_code)]

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::future::Future;
use std::pin::pin;
use std::task::{Context, Poll, Waker};

use moduo_contracts::model::ProjectStatus;
use moduo_contracts::vocab::TaskStatusCategory as Cat;
use moduo_tasks_core::importers::plan::{
    plan_task, ImportPlan, PlanComment, PlanPerson, PlanProject, PlanStatus, PlanTask,
};
use moduo_tasks_core::importers::run::{
    ImportApi, ImportContext, ImportCounts, NamedProject, NewImportProject, TaskAction, TaskAnswer,
};
use moduo_tasks_core::importers::sources::ImportSource;
use serde_json::{json, Map, Value};

/// Run a future whose every await is ready (the fake answers at once).
pub fn block_on<F: Future>(f: F) -> F::Output {
    let mut f = pin!(f);
    let mut cx = Context::from_waker(Waker::noop());
    match f.as_mut().poll(&mut cx) {
        Poll::Ready(v) => v,
        Poll::Pending => panic!("the fake API never waits"),
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Call {
    pub op: &'static str,
    pub input: Value,
}

pub fn call(op: &'static str, input: Value) -> Call {
    Call { op, input }
}

type Refuse = Box<dyn Fn(&str, &Value) -> Option<String>>;
pub type ActionOf = Box<dyn Fn(&Value) -> TaskAction>;

#[derive(Default)]
pub struct FakeApi {
    calls: RefCell<Vec<Call>>,
    statuses: RefCell<Vec<ProjectStatus>>,
    n: Rc0,
    pub refuse: Option<Refuse>,
    /// What the server answers for a task (default: created with an id, else updated).
    pub action_of: Option<ActionOf>,
}

#[derive(Default, Clone)]
pub struct Rc0(std::rc::Rc<Cell<u32>>);

fn status(project_id: &str, category: Cat, name: &str, position: f64) -> ProjectStatus {
    ProjectStatus {
        id: format!("st-{project_id}-{name}"),
        workspace_id: "ws".into(),
        project_id: Some(project_id.into()),
        category,
        name: name.into(),
        position,
        hidden: false,
        created_at: String::new(),
        updated_at: String::new(),
    }
}

impl FakeApi {
    pub fn refusing(f: impl Fn(&str, &Value) -> Option<String> + 'static) -> Self {
        Self {
            refuse: Some(Box::new(f)),
            ..Self::default()
        }
    }

    pub fn calls(&self) -> Vec<Call> {
        self.calls.borrow().clone()
    }

    /// "id-1", "id-2", … in call order.
    pub fn new_id(&self) -> Box<dyn FnMut() -> String> {
        let n = self.n.clone();
        Box::new(move || {
            n.0.set(n.0.get() + 1);
            format!("id-{}", n.0.get())
        })
    }

    fn record(&self, op: &'static str, input: Value) -> Result<(), String> {
        let refusal = self.refuse.as_ref().and_then(|f| f(op, &input));
        self.calls.borrow_mut().push(Call { op, input });
        refusal.map_or(Ok(()), Err)
    }

    fn seed(&self, project_id: &str) {
        for (c, name) in [
            (Cat::Backlog, "Backlog"),
            (Cat::Todo, "To do"),
            (Cat::InProgress, "In progress"),
            (Cat::Done, "Done"),
            (Cat::WontDo, "Won't do"),
        ] {
            self.statuses
                .borrow_mut()
                .push(status(project_id, c, name, 1.));
        }
    }
}

impl ImportApi for FakeApi {
    async fn begin_import(&self, ws: &str, source: &str, label: &str) -> Result<String, String> {
        self.record(
            "begin",
            json!({ "workspaceId": ws, "source": source, "label": label }),
        )?;
        Ok("run-1".into())
    }

    async fn create_import_project(
        &self,
        _ws: &str,
        _import_id: &str,
        project: &NewImportProject,
    ) -> Result<NamedProject, String> {
        let mut p = json!({ "id": project.id, "name": project.name });
        if let Some(d) = &project.description {
            p["description"] = json!(d);
        }
        self.record("project", json!({ "project": p }))?;
        self.seed(&project.id);
        Ok(NamedProject {
            id: project.id.clone(),
            name: project.name.clone(),
        })
    }

    async fn create_import_section(
        &self,
        _ws: &str,
        _import_id: &str,
        project_id: &str,
        section: &NamedProject,
    ) -> Result<String, String> {
        self.record(
            "section",
            json!({ "projectId": project_id, "section": { "id": section.id, "name": section.name } }),
        )?;
        Ok(section.id.clone())
    }

    async fn create_import_task(
        &self,
        _ws: &str,
        _import_id: &str,
        task: &Map<String, Value>,
        tags: Option<&[String]>,
    ) -> Result<TaskAnswer, String> {
        let task = Value::Object(task.clone());
        let mut input = json!({ "task": task });
        if let Some(t) = tags {
            input["tags"] = json!(t);
        }
        self.record("task", input)?;
        let action = match &self.action_of {
            Some(f) => f(&task),
            None if task.get("id").is_some() => TaskAction::Created,
            None => TaskAction::Updated,
        };
        let id = task
            .get("id")
            .and_then(Value::as_str)
            .map(str::to_string)
            .unwrap_or_else(|| format!("existing-{}", task["title"].as_str().unwrap_or("")));
        Ok(TaskAnswer { action, id })
    }

    async fn finish_import(&self, _ws: &str, _import_id: &str) -> Result<ImportCounts, String> {
        let calls = self.calls();
        let tasks = calls
            .iter()
            .filter(|c| c.op == "task" && c.input["task"].get("id").is_some())
            .count();
        let count = |op| calls.iter().filter(|c| c.op == op).count();
        let (projects, sections) = (count("project"), count("section"));
        self.record("finish", json!({}))?;
        Ok(ImportCounts {
            tasks_created: tasks,
            tasks_updated: 0,
            projects_created: projects,
            sections_created: sections,
        })
    }

    async fn list_statuses(&self, _ws: &str) -> Result<Vec<ProjectStatus>, String> {
        Ok(self.statuses.borrow().clone())
    }

    async fn create_status(
        &self,
        _ws: &str,
        project_id: &str,
        category: Cat,
        name: &str,
    ) -> Result<Vec<ProjectStatus>, String> {
        self.record(
            "status",
            json!({ "projectId": project_id, "category": category.as_str(), "name": name }),
        )?;
        self.statuses
            .borrow_mut()
            .push(status(project_id, category, name, 2.));
        Ok(self
            .statuses
            .borrow()
            .iter()
            .filter(|s| s.project_id.as_deref() == Some(project_id))
            .cloned()
            .collect())
    }

    async fn add_comment(&self, _ws: &str, task_id: &str, body: &str) -> Result<(), String> {
        self.record("comment", json!({ "entityId": task_id, "body": body }))
    }
}

/// The importer's picks in the preview: Maya is a member, Jan left Unassigned.
pub fn picks() -> HashMap<String, Option<String>> {
    HashMap::from([
        ("maya@example.com".to_string(), Some("maya".to_string())),
        ("jan@acme.com".to_string(), None),
    ])
}

pub fn ctx() -> ImportContext {
    ImportContext {
        workspace_id: "ws".into(),
        user_id: "me".into(),
        ..ImportContext::default()
    }
}

fn who(name: &str, email: &str) -> Option<PlanPerson> {
    Some(PlanPerson {
        name: Some(name.into()),
        email: Some(email.into()),
    })
}

pub fn trello_plan() -> ImportPlan {
    let t = |key: &str, title: &str| PlanTask::new(key, title);
    ImportPlan {
        source: ImportSource::Trello,
        label: "Website launch".into(),
        projects: vec![PlanProject {
            name: "Website launch".into(),
            description: "For October.".into(),
            sections: vec!["Week 1".into()],
            statuses: vec![
                PlanStatus {
                    name: "To Do".into(),
                    category: Cat::Todo,
                },
                PlanStatus {
                    name: "Doing".into(),
                    category: Cat::InProgress,
                },
            ],
            tasks: vec![
                plan_task(PlanTask {
                    status: Some("Doing".into()),
                    category: Cat::InProgress,
                    section: Some("Week 1".into()),
                    tags: vec!["Design".into()],
                    assignee: who("Maya Chen", "maya@example.com"),
                    comments: vec![PlanComment {
                        author: Some("Riley".into()),
                        on: Some("2026-10-06".into()),
                        text: "Option two.".into(),
                    }],
                    ..t("c1", "Hero copy")
                }),
                plan_task(PlanTask {
                    parent_key: Some("c1".into()),
                    category: Cat::Done,
                    ..t("c1/i1", "Draft")
                }),
                plan_task(PlanTask {
                    status: Some("To Do".into()),
                    assignee: who("Jan Novak", "jan@acme.com"),
                    ..t("c2", "Photos")
                }),
                plan_task(t("c3", "Analytics")),
            ],
        }],
        skipped: Default::default(),
        notes: Default::default(),
    }
}

/// The task payloads sent, in order.
pub fn tasks_of(calls: &[Call]) -> Vec<Value> {
    calls
        .iter()
        .filter(|c| c.op == "task")
        .map(|c| c.input["task"].clone())
        .collect()
}

/// `toMatchObject`: every key of `want` is in `got` with that value.
pub fn assert_matches(got: &Value, want: &Value) {
    for (k, v) in want.as_object().unwrap() {
        assert_eq!(got.get(k), Some(v), "{k} in {got}");
    }
}
