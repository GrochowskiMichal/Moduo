//! Jira's issue CSV (`jira.ts`): one row per issue, with repeated columns for several values. An
//! issue's key is its issue key ("WEB-42"); its Jira project is the Moduo project; an epic becomes a
//! section named after it, a sub-task a subtask; the status keeps its name, in the category Jira's
//! "Status Category" gives (a resolution like Won't Do makes it Won't do). Original Estimate
//! (seconds) becomes the estimate; story points and start dates aren't kept.

use std::collections::HashMap;

use moduo_contracts::vocab::TaskStatusCategory;

use super::asana::without_ext;
use super::csv::{header_has, parse_csv, CsvColumns};
use super::dates::jira_due;
use super::plan::{
    add_section, add_status, bump, category_from_name, clean_tags, clip_description, due_or_text,
    empty_plan, keep_comments, move_subtasks_to_parents, person_from, plan_task, priority_of,
    project_named, shape_all, ImportPlan, NoteKind, PlanComment, PlanTask, SkipReason,
};
use super::sources::ImportSource;

pub const JIRA_COLUMNS: [&str; 4] = ["Summary", "Issue key", "Issue id", "Status"];

pub fn looks_like_jira(header: &[String]) -> bool {
    header_has(header, &JIRA_COLUMNS)
}

fn status_category(word: &str) -> Option<TaskStatusCategory> {
    match word {
        "to do" => Some(TaskStatusCategory::Todo),
        "in progress" => Some(TaskStatusCategory::InProgress),
        "done" => Some(TaskStatusCategory::Done),
        _ => None,
    }
}

const WONT_DO_RESOLUTIONS: [&str; 8] = [
    "won't do",
    "won’t do",
    "wont do",
    "won't fix",
    "duplicate",
    "cannot reproduce",
    "declined",
    "rejected",
];

/// "06/Oct/26 10:15 AM;<account id>;text": the text and its day (never the id).
pub fn jira_comment(raw: &str) -> Option<PlanComment> {
    let first = raw.find(';');
    let second = first.and_then(|f| raw[f + 1..].find(';').map(|s| f + 1 + s));
    let (Some(first), Some(second)) = (first, second) else {
        let t = raw.trim();
        return (!t.is_empty()).then(|| PlanComment {
            author: None,
            on: None,
            text: t.into(),
        });
    };
    let text = raw[second + 1..].trim();
    (!text.is_empty()).then(|| PlanComment {
        author: None,
        on: jira_due(&raw[..first]).map(|d| d.due_on),
        text: text.into(),
    })
}

fn or<'a>(a: &'a str, b: &'a str) -> &'a str {
    if a.is_empty() {
        b
    } else {
        a
    }
}

pub fn read_jira(text: &str, file_name: &str) -> ImportPlan {
    let mut plan = empty_plan(ImportSource::Jira, &without_ext(file_name, ".csv"));
    let table = parse_csv(text);
    let col = CsvColumns::new(&table.header);
    // Epics first: their issues file into a section named after them.
    let mut key_of_id: HashMap<String, String> = HashMap::new();
    let mut epics: HashMap<String, String> = HashMap::new();
    for row in &table.rows {
        let (key, id) = (col.get(row, "Issue key"), col.get(row, "Issue id"));
        if !key.is_empty() && !id.is_empty() {
            key_of_id.insert(id.into(), key.into());
        }
        if !key.is_empty() && col.get(row, "Issue Type").eq_ignore_ascii_case("epic") {
            epics.insert(key.into(), or(col.get(row, "Summary"), key).into());
        }
    }
    let parent_key_of = |row: &[String]| -> Option<String> {
        let raw = or(
            or(col.get(row, "Parent key"), col.get(row, "Parent")),
            col.get(row, "Parent id"),
        );
        (!raw.is_empty()).then(|| {
            key_of_id
                .get(raw)
                .cloned()
                .unwrap_or_else(|| raw.to_string())
        })
    };
    for row in &table.rows {
        let key = col.get(row, "Issue key");
        if key.is_empty() {
            continue;
        }
        let pi = project_named(
            &mut plan,
            or(
                or(col.get(row, "Project name"), col.get(row, "Project key")),
                "Jira",
            ),
        );
        if let Some(epic) = epics.get(key) {
            add_section(&mut plan.projects[pi], epic);
            // The epic's own text and comments stay in Jira.
            bump(&mut plan.notes, NoteKind::EpicAsSection, 1);
            continue;
        }
        let title = col.get(row, "Summary");
        if title.is_empty() {
            bump(&mut plan.skipped, SkipReason::Untitled, 1);
            continue;
        }
        let parent = parent_key_of(row);
        let epic_of = parent.as_ref().and_then(|p| epics.get(p));
        let section = epic_of.and_then(|e| add_section(&mut plan.projects[pi], e));
        let state = or(col.get(row, "Status"), "To Do");
        let resolution = col.get(row, "Resolution").to_lowercase();
        let mut category = category_from_name(state)
            .or_else(|| status_category(&col.get(row, "Status Category").to_lowercase()))
            .unwrap_or(if resolution.is_empty() {
                TaskStatusCategory::Todo
            } else {
                TaskStatusCategory::Done
            });
        if category == TaskStatusCategory::Done
            && WONT_DO_RESOLUTIONS.contains(&resolution.as_str())
        {
            category = TaskStatusCategory::WontDo;
        }
        let status = add_status(&mut plan.projects[pi], state, category);
        let (priority, tag) = priority_of(col.get(row, "Priority"));
        let mut labels = col.all(row, "Labels");
        labels.extend(tag);
        let due_raw = col.get(row, "Due Date");
        let due = jira_due(due_raw);
        let (_, description) = due_or_text(
            &mut plan,
            due_raw,
            |v| jira_due(v).map(|d| d.due_on),
            clip_description(col.get(row, "Description")),
        );
        if !col.get(row, "Custom field (Start date)").is_empty()
            || !col.get(row, "Start date").is_empty()
        {
            bump(&mut plan.notes, NoteKind::StartDropped, 1);
        }
        if !col.get(row, "Custom field (Story Points)").is_empty()
            || !col.get(row, "Story Points").is_empty()
        {
            bump(&mut plan.notes, NoteKind::EstimateDropped, 1);
        }
        bump(
            &mut plan.notes,
            NoteKind::AttachmentsDropped,
            col.all(row, "Attachment").len(),
        );
        let seconds: i64 = col.get(row, "Original Estimate").parse().unwrap_or(0);
        let comments: Vec<PlanComment> = col
            .all(row, "Comment")
            .iter()
            .filter_map(|c| jira_comment(c))
            .collect();
        let comments = keep_comments(&mut plan.notes, comments);
        let task = plan_task(PlanTask {
            parent_key: parent.filter(|p| !epics.contains_key(p)),
            description,
            section,
            status,
            category,
            due_on: due.as_ref().map(|d| d.due_on.clone()),
            due_time: due.and_then(|d| d.due_time),
            priority,
            estimate_minutes: (seconds > 0).then(|| (seconds as f64 / 60.).round() as i64),
            tags: clean_tags(&labels),
            assignee: person_from(col.get(row, "Assignee"), ""),
            comments,
            ..PlanTask::new(key, title)
        });
        plan.projects[pi].tasks.push(task);
    }
    move_subtasks_to_parents(&mut plan);
    shape_all(&mut plan);
    plan
}
