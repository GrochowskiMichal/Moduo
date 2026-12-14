//! `runImport` itself (`run.ts`): projects, statuses, sections, then every project's top-level
//! tasks, then the subtasks, then the finish. Split from `run.rs` for size.

use std::collections::{HashMap, HashSet};

use serde_json::{json, Map, Value};

use super::plan::{category_from_name, person_key, squash, PlanTask};
use super::run::{
    comment_body, ImportApi, ImportContext, ImportCounts, ImportDone, ImportOutcome, NamedProject,
    NewImportProject, ProjectTarget, ResolvedPlan, RunOptions, TaskAction,
};
use crate::order::positions::positions_after;

/// A tag refusal names tags; the task can still be made without them.
fn is_tag_refusal(message: &str) -> bool {
    message
        .to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .any(|w| w == "tag" || w == "tags")
}

/// A status name that is a category word ("To Do", "Done", "Backlog").
fn word_is_category(name: &str) -> bool {
    ["backlog", "todo", "inprogress", "done", "wontdo"].contains(&squash(name).as_str())
}

struct Job<'a> {
    task: &'a PlanTask,
    project_id: String,
    position: String,
}

#[derive(Default)]
struct Tally {
    done: usize,
    failed: usize,
    first_error: Option<String>,
    tags_left_off: usize,
    comments: usize,
    comments_failed: usize,
    unassigned: usize,
    matched_earlier: usize,
    stopped: bool,
}

impl Tally {
    fn fail(&mut self, message: &str, count: usize) {
        self.failed += count;
        if self.first_error.is_none() {
            self.first_error = Some(message.to_string());
        }
    }
}

fn put(p: &mut Map<String, Value>, k: &str, v: Option<Value>) {
    if let Some(v) = v {
        p.insert(k.into(), v);
    }
}

/// The file's words and dates on a payload.
fn words_and_dates(p: &mut Map<String, Value>, task: &PlanTask) {
    put(p, "due_on", task.due_on.as_ref().map(|d| json!(d)));
    put(p, "due_time", task.due_time.as_ref().map(|d| json!(d)));
    put(
        p,
        "recurrence",
        task.recurrence.as_ref().map(|r| r.to_value()),
    );
    put(p, "priority", task.priority.map(|x| json!(x.as_str())));
    put(
        p,
        "estimate_minutes",
        task.estimate_minutes.filter(|&m| m != 0).map(|m| json!(m)),
    );
}

/// Write a resolved plan through the import engine. Err only when the run couldn't begin.
pub async fn run_import<A: ImportApi>(
    api: &A,
    resolved: &ResolvedPlan,
    ctx: &ImportContext,
    mut opts: RunOptions,
) -> ImportOutcome {
    let plan = &resolved.plan;
    let ws = ctx.workspace_id.as_str();
    let source = plan.source.as_str();
    let import_id = api.begin_import(ws, source, &plan.label).await?;
    let total: usize = plan.projects.iter().map(|p| p.tasks.len()).sum();
    let mut t = Tally::default();
    let mut made_projects: Vec<NamedProject> = Vec::new();
    let stopped = |o: &RunOptions| o.stop.as_ref().is_some_and(|s| s.get());
    let tick = |t: &mut Tally, o: &mut RunOptions| {
        t.done += 1;
        if let Some(f) = o.on_progress.as_mut() {
            f(t.done, total);
        }
    };

    // Projects: the one a re-run's tasks are in, or a new one.
    let mut project_id_of: Vec<Option<String>> = Vec::new();
    for (i, project) in plan.projects.iter().enumerate() {
        if let Some(ProjectTarget::Existing { project_id, .. }) = resolved.targets.get(i) {
            project_id_of.push(Some(project_id.clone()));
            continue;
        }
        let new = NewImportProject {
            id: (opts.new_id)(),
            name: project.name.clone(),
            description: (!project.description.is_empty()).then(|| project.description.clone()),
        };
        match api.create_import_project(ws, &import_id, &new).await {
            Ok(made) => {
                project_id_of.push(Some(made.id.clone()));
                made_projects.push(made);
            }
            Err(e) => {
                project_id_of.push(None);
                t.fail(&e, project.tasks.len());
                for _ in &project.tasks {
                    tick(&mut t, &mut opts);
                }
            }
        }
    }

    // Statuses each project needs, by name; made where missing.
    let lower_key = |pid: &str, name: &str| format!("{pid}␟{}", name.to_lowercase());
    let mut status_id_of: HashMap<String, String> = HashMap::new();
    let needs = plan
        .projects
        .iter()
        .zip(&project_id_of)
        .any(|(p, id)| !p.statuses.is_empty() && id.is_some());
    if needs {
        let all = api.list_statuses(ws).await.unwrap_or_default();
        for (project, pid) in plan.projects.iter().zip(&project_id_of) {
            let Some(pid) = pid else { continue };
            for s in all
                .iter()
                .filter(|s| s.project_id.as_deref() == Some(pid.as_str()))
            {
                status_id_of.insert(lower_key(pid, &s.name), s.id.clone());
            }
            for status in &project.statuses {
                if status_id_of.contains_key(&lower_key(pid, &status.name)) {
                    continue;
                }
                // A name that is its own category ("Done", "To Do") is that category's first status.
                if category_from_name(&status.name) == Some(status.category)
                    && word_is_category(&status.name)
                {
                    continue;
                }
                // Refused: its tasks land in the category's first status instead.
                if let Ok(set) = api
                    .create_status(ws, pid, status.category, &status.name)
                    .await
                {
                    for s in set {
                        status_id_of.insert(lower_key(pid, &s.name), s.id);
                    }
                }
            }
        }
    }

    // Sections: one of that name already in the project, else made by the run.
    let mut section_id_of: HashMap<String, String> = HashMap::new();
    for s in &ctx.sections {
        section_id_of.insert(lower_key(&s.project_id, &s.name), s.id.clone());
    }
    for (project, pid) in plan.projects.iter().zip(&project_id_of) {
        let Some(pid) = pid else { continue };
        for name in &project.sections {
            let k = lower_key(pid, name);
            if section_id_of.contains_key(&k) {
                continue;
            }
            let section = NamedProject {
                id: (opts.new_id)(),
                name: name.clone(),
            };
            // Refused: its tasks land without a section.
            if let Ok(id) = api
                .create_import_section(ws, &import_id, pid, &section)
                .await
            {
                section_id_of.insert(k, id);
            }
        }
    }

    // Tasks: every project's top-level tasks first, then the subtasks.
    let mut parents: Vec<Job<'_>> = Vec::new();
    let mut children: Vec<Job<'_>> = Vec::new();
    for (project, pid) in plan.projects.iter().zip(&project_id_of) {
        let Some(pid) = pid else { continue };
        let here: Vec<&str> = ctx
            .tasks
            .iter()
            .filter(|t| &t.bucket_id == pid)
            .map(|t| t.position.as_str())
            .collect();
        let positions = positions_after(project.tasks.len() as i64, &here);
        for (n, task) in project.tasks.iter().enumerate() {
            let job = Job {
                task,
                project_id: pid.clone(),
                position: positions[n].clone(),
            };
            if task.parent_key.is_some() {
                children.push(job)
            } else {
                parents.push(job)
            }
        }
    }
    let mut id_of_key: HashMap<String, String> = HashMap::new();
    let mut place_of_key: HashMap<String, (String, Option<String>)> = HashMap::new();
    let mut failed_keys: HashSet<String> = HashSet::new();
    for job in parents.iter().chain(children.iter()) {
        let task = job.task;
        if stopped(&opts) {
            t.stopped = true;
            continue;
        }
        let prior = resolved.existing.get(&task.key);
        let parent_id = task
            .parent_key
            .as_ref()
            .and_then(|k| id_of_key.get(k))
            .cloned();
        if task
            .parent_key
            .as_ref()
            .is_some_and(|k| parent_id.is_none() || failed_keys.contains(k))
        {
            failed_keys.insert(task.key.clone());
            t.fail("A subtask's parent couldn't be imported.", 1);
            tick(&mut t, &mut opts);
            continue;
        }
        let imported = json!({ "source": source, "key": task.key });
        let mut payload = Map::new();
        payload.insert("title".into(), json!(task.title));
        payload.insert("description".into(), json!(task.description));
        if prior.is_none() {
            let parent_place = task
                .parent_key
                .as_ref()
                .and_then(|k| place_of_key.get(k))
                .cloned();
            let bucket_id = parent_place
                .as_ref()
                .map_or(job.project_id.clone(), |p| p.0.clone());
            let section_id = match &parent_place {
                Some(p) => p.1.clone(),
                None => task
                    .section
                    .as_ref()
                    .and_then(|s| section_id_of.get(&lower_key(&bucket_id, s)).cloned()),
            };
            let status_id = task
                .status
                .as_ref()
                .and_then(|s| status_id_of.get(&lower_key(&bucket_id, s)));
            payload.insert("id".into(), json!((opts.new_id)()));
            payload.insert("bucket_id".into(), json!(bucket_id));
            payload.insert("position".into(), json!(job.position));
            match status_id {
                Some(id) => payload.insert("status_id".into(), json!(id)),
                None => payload.insert("status".into(), json!(task.category.status_word())),
            };
            put(&mut payload, "section_id", section_id.map(|s| json!(s)));
            put(
                &mut payload,
                "parent_id",
                parent_id.as_ref().map(|s| json!(s)),
            );
        }
        payload.insert("imported_from".into(), imported.clone());
        words_and_dates(&mut payload, task);
        if prior.is_none() {
            // The person the importer picked for the file's name or email.
            let member = task
                .assignee
                .as_ref()
                .and_then(|a| opts.assignee_of.get(&person_key(a)).cloned().flatten());
            let who = match member {
                Some(m) => Some(m),
                None if task.assignee.is_none() && opts.assign_nobody_to_me => {
                    Some(ctx.user_id.clone())
                }
                None => {
                    t.unassigned += 1;
                    None
                }
            };
            payload.insert("assignee_id".into(), json!(who));
        }
        // A teammate on a task with comments is assigned after the comments, in the run's re-send:
        // each comment would otherwise be a notice to them.
        let assign_after = match payload.get("assignee_id").and_then(Value::as_str) {
            Some(a) if prior.is_none() && !task.comments.is_empty() && a != ctx.user_id => {
                Some(a.to_string())
            }
            _ => None,
        };
        if assign_after.is_some() {
            payload.insert("assignee_id".into(), Value::Null);
        }
        let answer = match api
            .create_import_task(ws, &import_id, &payload, Some(&task.tags))
            .await
        {
            Ok(a) => a,
            Err(e) if !task.tags.is_empty() && is_tag_refusal(&e) => {
                match api.create_import_task(ws, &import_id, &payload, None).await {
                    Ok(a) => {
                        t.tags_left_off += 1;
                        a
                    }
                    Err(e2) => {
                        failed_keys.insert(task.key.clone());
                        t.fail(&e2, 1);
                        tick(&mut t, &mut opts);
                        continue;
                    }
                }
            }
            Err(e) => {
                failed_keys.insert(task.key.clone());
                t.fail(&e, 1);
                tick(&mut t, &mut opts);
                continue;
            }
        };
        id_of_key.insert(task.key.clone(), answer.id.clone());
        let place = match prior {
            Some(p) => (p.bucket_id.clone(), p.section_id.clone()),
            None => (
                payload["bucket_id"].as_str().unwrap_or("").to_string(),
                payload
                    .get("section_id")
                    .and_then(Value::as_str)
                    .map(str::to_string),
            ),
        };
        place_of_key.insert(task.key.clone(), place);
        // The app took it for new, but the server found an earlier import of yours with this key.
        if prior.is_none() && answer.action == TaskAction::Updated {
            t.matched_earlier += 1;
        }
        // Comments on a task this run made, then the task once more by key (with its teammate),
        // so the run's own comments don't count as a change made after it (Undo).
        if answer.action == TaskAction::Created && !task.comments.is_empty() {
            let mut added = 0;
            for c in &task.comments {
                match api
                    .add_comment(ws, &answer.id, &comment_body(c, plan.source))
                    .await
                {
                    Ok(()) => added += 1,
                    Err(_) => t.comments_failed += 1,
                }
            }
            t.comments += added;
            if added > 0 || assign_after.is_some() {
                let mut again = Map::new();
                again.insert("title".into(), json!(task.title));
                again.insert("imported_from".into(), imported);
                put(
                    &mut again,
                    "assignee_id",
                    assign_after.as_ref().map(|a| json!(a)),
                );
                // Refused: the task stays; Undo would then keep it as changed.
                if api
                    .create_import_task(ws, &import_id, &again, None)
                    .await
                    .is_err()
                    && assign_after.is_some()
                {
                    t.unassigned += 1;
                }
            }
        }
        tick(&mut t, &mut opts);
    }

    let (made, counts_unknown) = match api.finish_import(ws, &import_id).await {
        Ok(m) => (m, false),
        // The run stays open; what landed is still in it and Undo still works.
        Err(_) => (ImportCounts::default(), true),
    };
    let stopped_now = stopped(&opts);
    Ok(ImportDone {
        import_id,
        made,
        projects: made_projects,
        failed: t.failed,
        first_error: t.first_error,
        tags_left_off: t.tags_left_off,
        comments: t.comments,
        comments_failed: t.comments_failed,
        unassigned: t.unassigned,
        matched_earlier: t.matched_earlier,
        counts_unknown,
        stopped: t.stopped || stopped_now,
    })
}
