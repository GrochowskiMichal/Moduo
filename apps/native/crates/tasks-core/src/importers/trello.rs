//! A Trello board's JSON export (`trello.ts`): the board is one project; its open lists become the
//! project's statuses, each with a category the preview asks you to confirm; cards become tasks,
//! their checklist items subtasks, their labels tags (a label with no name by its colour), their
//! comments comments. A card's key is its short link. Archived cards and the cards of archived
//! lists stay behind. Due times are moments: they land in your Time & region zone. Trello's export
//! names members without emails, so assignees aren't matched by email.

use std::collections::HashMap;

use moduo_contracts::vocab::TaskStatusCategory;
use serde_json::{Map, Value};

use super::asana::without_ext;
use super::dates::{due_from_instant, iso_day};
use super::plan::{
    add_status, bump, category_from_name, clean_tags, clip_description, empty_plan, keep_comments,
    person_from, plan_task, project_named, shape_project_tasks, ImportPlan, NoteKind, PlanComment,
    PlanPerson, PlanTask, SkipReason,
};
use super::sources::ImportSource;

static EMPTY: std::sync::LazyLock<Map<String, Value>> = std::sync::LazyLock::new(Map::new);

fn obj(v: Option<&Value>) -> &Map<String, Value> {
    v.and_then(Value::as_object).unwrap_or(&EMPTY)
}
fn arr(v: Option<&Value>) -> Vec<&Map<String, Value>> {
    v.and_then(Value::as_array)
        .map(|a| a.iter().map(|x| x.as_object().unwrap_or(&EMPTY)).collect())
        .unwrap_or_default()
}
fn str_of<'a>(o: &'a Map<String, Value>, k: &str) -> &'a str {
    o.get(k).and_then(Value::as_str).unwrap_or("")
}
fn pos(o: &Map<String, Value>) -> f64 {
    match o.get("pos") {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.),
        Some(Value::String(s)) => s.parse().unwrap_or(f64::NAN),
        _ => 0.,
    }
}
fn by_pos(a: &&Map<String, Value>, b: &&Map<String, Value>) -> std::cmp::Ordering {
    pos(a)
        .partial_cmp(&pos(b))
        .unwrap_or(std::cmp::Ordering::Equal)
}
fn truthy(o: &Map<String, Value>, k: &str) -> bool {
    match o.get(k) {
        None | Some(Value::Null) | Some(Value::Bool(false)) => false,
        Some(Value::String(s)) => !s.is_empty(),
        Some(Value::Number(n)) => n.as_f64() != Some(0.),
        _ => true,
    }
}

/// A Trello board export: an object with lists and cards.
pub fn looks_like_trello(data: &Value) -> bool {
    data.get("lists").is_some_and(Value::is_array) && data.get("cards").is_some_and(Value::is_array)
}

/// The category a list's name suggests; a list with no telling name is To do.
pub fn list_category(name: &str) -> TaskStatusCategory {
    category_from_name(name).unwrap_or_else(|| {
        let n = name.to_lowercase();
        let words: Vec<&str> = n.split(|c: char| !c.is_alphanumeric()).collect();
        if words
            .iter()
            .any(|w| matches!(*w, "waiting" | "blocked" | "review"))
        {
            TaskStatusCategory::InProgress
        } else {
            TaskStatusCategory::Todo
        }
    })
}

pub fn read_trello(data: &Value, file_name: &str, zone: &str) -> ImportPlan {
    let board = data.as_object().unwrap_or(&EMPTY);
    let named = str_of(board, "name").trim();
    let name = if named.is_empty() {
        without_ext(file_name, ".json")
    } else {
        named.to_string()
    };
    let mut plan = empty_plan(ImportSource::Trello, &name);
    let pi = project_named(&mut plan, &name);
    plan.projects[pi].description = clip_description(str_of(board, "desc"));

    let mut lists = arr(board.get("lists"));
    lists.sort_by(by_pos);
    let mut open_lists: HashMap<String, String> = HashMap::new();
    for list in &lists {
        if list.get("closed") == Some(&Value::Bool(true)) {
            continue;
        }
        let n = str_of(list, "name");
        let kept = add_status(
            &mut plan.projects[pi],
            if n.is_empty() { "Untitled list" } else { n },
            list_category(n),
        );
        if let Some(k) = kept {
            open_lists.insert(str_of(list, "id").into(), k);
        }
    }
    let mut label_name: HashMap<String, String> = HashMap::new();
    for label in arr(board.get("labels")) {
        let n = str_of(label, "name").trim();
        let n = if n.is_empty() {
            str_of(label, "color").trim()
        } else {
            n
        };
        label_name.insert(str_of(label, "id").into(), n.into());
    }
    // Board members by id: their full name (Trello's export carries no emails).
    let mut member_names: HashMap<String, String> = HashMap::new();
    for m in arr(board.get("members")) {
        let n = str_of(m, "fullName").trim();
        let n = if n.is_empty() {
            str_of(m, "username").trim()
        } else {
            n
        };
        member_names.insert(str_of(m, "id").into(), n.into());
    }
    // A member the board's list doesn't name gets a number of their own ("Trello member 1, 2…").
    let mut unnamed: HashMap<String, usize> = HashMap::new();
    let mut member_of = |id: &str| -> PlanPerson {
        if let Some(p) = person_from(member_names.get(id).map_or("", String::as_str), "") {
            return p;
        }
        let next = unnamed.len() + 1;
        let n = *unnamed.entry(id.to_string()).or_insert(next);
        PlanPerson {
            name: Some(format!("Trello member {n}")),
            email: None,
        }
    };
    let mut checklists = arr(board.get("checklists"));
    checklists.sort_by(by_pos);
    let mut checklists_of: HashMap<String, Vec<&Map<String, Value>>> = HashMap::new();
    for cl in checklists {
        checklists_of
            .entry(str_of(cl, "idCard").into())
            .or_default()
            .push(cl);
    }
    // Comments go oldest first (the export lists actions newest first).
    let mut comments_of: HashMap<String, Vec<PlanComment>> = HashMap::new();
    let mut actions = arr(board.get("actions"));
    actions.sort_by(|a, b| str_of(a, "date").cmp(str_of(b, "date")));
    for action in actions {
        if str_of(action, "type") != "commentCard" {
            continue;
        }
        let d = obj(action.get("data"));
        let card = str_of(obj(d.get("card")), "id");
        let text = str_of(d, "text").trim();
        if card.is_empty() || text.is_empty() {
            continue;
        }
        let author = str_of(obj(action.get("memberCreator")), "fullName").trim();
        comments_of
            .entry(card.into())
            .or_default()
            .push(PlanComment {
                author: (!author.is_empty()).then(|| author.into()),
                on: iso_day(str_of(action, "date")),
                text: text.into(),
            });
    }
    let list_at = |id: Option<&Value>| {
        lists
            .iter()
            .position(|l| l.get("id") == id)
            .map_or(-1, |i| i as i64)
    };
    let mut cards = arr(board.get("cards"));
    cards.sort_by(|a, b| {
        list_at(a.get("idList"))
            .cmp(&list_at(b.get("idList")))
            .then_with(|| by_pos(a, b))
    });
    for card in cards {
        let status = open_lists.get(str_of(card, "idList")).cloned();
        let Some(status) = status.filter(|_| card.get("closed") != Some(&Value::Bool(true))) else {
            bump(&mut plan.skipped, SkipReason::Archived, 1);
            continue;
        };
        let title = str_of(card, "name").trim();
        if title.is_empty() {
            bump(&mut plan.skipped, SkipReason::Untitled, 1);
            continue;
        }
        let short = str_of(card, "shortLink");
        let key = if short.is_empty() {
            str_of(card, "id")
        } else {
            short
        }
        .to_string();
        let due = if truthy(card, "due") {
            due_from_instant(str_of(card, "due"), zone)
        } else {
            None
        };
        if truthy(card, "start") {
            bump(&mut plan.notes, NoteKind::StartDropped, 1);
        }
        let attachments = obj(card.get("badges"))
            .get("attachments")
            .and_then(Value::as_u64)
            .unwrap_or(0);
        bump(
            &mut plan.notes,
            NoteKind::AttachmentsDropped,
            attachments as usize,
        );
        let label_ids = card
            .get("idLabels")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let names: Vec<String> = label_ids
            .iter()
            .filter_map(|id| label_name.get(&value_text(id)).cloned())
            .filter(|n| !n.is_empty())
            .collect();
        let first_member = card
            .get("idMembers")
            .and_then(Value::as_array)
            .and_then(|m| m.first())
            .map(value_text);
        let category = plan.projects[pi]
            .statuses
            .iter()
            .find(|s| s.name == status)
            .map_or(TaskStatusCategory::Todo, |s| s.category);
        let comments = keep_comments(
            &mut plan.notes,
            comments_of.remove(str_of(card, "id")).unwrap_or_default(),
        );
        let task = plan_task(PlanTask {
            description: clip_description(str_of(card, "desc")),
            status: Some(status),
            category,
            due_on: due.as_ref().map(|d| d.due_on.clone()),
            due_time: due.and_then(|d| d.due_time),
            tags: clean_tags(&names),
            // A card's first member is its one assignee (Moduo has one).
            assignee: first_member.map(|m| member_of(&m)),
            comments,
            ..PlanTask::new(&key, title)
        });
        plan.projects[pi].tasks.push(task);
        let lists_here = checklists_of
            .get(str_of(card, "id"))
            .cloned()
            .unwrap_or_default();
        for cl in &lists_here {
            let cl_name = str_of(cl, "name").trim();
            let prefix = if lists_here.len() > 1 && !cl_name.is_empty() {
                format!("{cl_name}: ")
            } else {
                String::new()
            };
            let mut items = arr(cl.get("checkItems"));
            items.sort_by(by_pos);
            for item in items {
                let item_title = str_of(item, "name").trim();
                if item_title.is_empty() {
                    bump(&mut plan.skipped, SkipReason::Untitled, 1);
                    continue;
                }
                let item_due = if truthy(item, "due") {
                    due_from_instant(str_of(item, "due"), zone)
                } else {
                    None
                };
                let sub = plan_task(PlanTask {
                    parent_key: Some(key.clone()),
                    category: if str_of(item, "state") == "complete" {
                        TaskStatusCategory::Done
                    } else {
                        TaskStatusCategory::Todo
                    },
                    due_on: item_due.as_ref().map(|d| d.due_on.clone()),
                    due_time: item_due.and_then(|d| d.due_time),
                    assignee: truthy(item, "idMember").then(|| member_of(str_of(item, "idMember"))),
                    ..PlanTask::new(
                        &format!("{key}/{}", str_of(item, "id")),
                        &format!("{prefix}{item_title}"),
                    )
                });
                plan.projects[pi].tasks.push(sub);
            }
        }
    }
    let project = &mut plan.projects[pi];
    shape_project_tasks(&mut plan.notes, project);
    if project.tasks.is_empty() {
        plan.projects.clear();
    }
    plan
}

fn value_text(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        other => other.to_string(),
    }
}
