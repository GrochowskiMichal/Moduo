//! Asana's project CSV (`asana.ts`): one row per task, subtasks included ("Parent task" names the
//! parent by its name). A task's key is its Task ID; the project is "Projects" (its first), else the
//! file's name; "Section/Column" is the section; "Completed At" makes it done; "Assignee Email"
//! finds the person. Start dates aren't kept.

use std::collections::HashMap;

use moduo_contracts::vocab::TaskStatusCategory;

use super::csv::{header_has, parse_csv, CsvColumns};
use super::dates::{iso_day, slash_due};
use super::plan::{
    add_section, bump, clean_tags, clip_description, due_or_text, empty_plan,
    move_subtasks_to_parents, person_from, plan_task, priority_of, project_named, shape_all,
    ImportPlan, NoteKind, PlanTask, SkipReason,
};
use super::sources::ImportSource;

pub const ASANA_COLUMNS: [&str; 4] = ["Task ID", "Name", "Section/Column", "Completed At"];

pub fn looks_like_asana(header: &[String]) -> bool {
    header_has(header, &ASANA_COLUMNS)
}

fn day_of(v: &str) -> Option<String> {
    iso_day(v).or_else(|| slash_due(v).map(|d| d.due_on))
}

fn strip_ext(name: &str, ext: &str) -> String {
    let lower = name.to_lowercase();
    if lower.ends_with(ext) {
        name[..name.len() - ext.len()].to_string()
    } else {
        name.to_string()
    }
}

pub(crate) fn without_ext(name: &str, ext: &str) -> String {
    strip_ext(name, ext)
}

pub fn read_asana(text: &str, file_name: &str) -> ImportPlan {
    let base = strip_ext(file_name, ".csv");
    let fallback = if base.is_empty() {
        "Asana".to_string()
    } else {
        base
    };
    let mut plan = empty_plan(ImportSource::Asana, &fallback);
    let table = parse_csv(text);
    let col = CsvColumns::new(&table.header);
    // "Parent task" is a name: the first task of that name in the file.
    let mut id_of_name: HashMap<String, String> = HashMap::new();
    for row in &table.rows {
        let (name, id) = (col.get(row, "Name").to_lowercase(), col.get(row, "Task ID"));
        if !name.is_empty() && !id.is_empty() {
            id_of_name.entry(name).or_insert_with(|| id.to_string());
        }
    }
    for row in &table.rows {
        let id = col.get(row, "Task ID");
        if id.is_empty() {
            continue;
        }
        let title = col.get(row, "Name");
        if title.is_empty() {
            bump(&mut plan.skipped, SkipReason::Untitled, 1);
            continue;
        }
        let first = col
            .get(row, "Projects")
            .split(',')
            .next()
            .unwrap_or("")
            .trim();
        let pi = project_named(&mut plan, if first.is_empty() { &fallback } else { first });
        let parent_name = col.get(row, "Parent task");
        let parent_key = (!parent_name.is_empty())
            .then(|| id_of_name.get(&parent_name.to_lowercase()).cloned())
            .flatten();
        let section = if parent_key.is_some() {
            None
        } else {
            add_section(&mut plan.projects[pi], col.get(row, "Section/Column"))
        };
        if !col.get(row, "Start Date").is_empty() {
            bump(&mut plan.notes, NoteKind::StartDropped, 1);
        }
        let (priority, tag) = priority_of(col.get(row, "Priority"));
        let mut tags: Vec<String> = col
            .get(row, "Tags")
            .split(',')
            .map(|t| t.trim().to_string())
            .collect();
        tags.extend(tag);
        let (due_on, description) = due_or_text(
            &mut plan,
            col.get(row, "Due Date"),
            day_of,
            clip_description(col.get(row, "Notes")),
        );
        let task = plan_task(PlanTask {
            parent_key,
            description,
            section,
            category: if col.get(row, "Completed At").is_empty() {
                TaskStatusCategory::Todo
            } else {
                TaskStatusCategory::Done
            },
            due_on,
            priority,
            tags: clean_tags(&tags),
            assignee: person_from(col.get(row, "Assignee"), col.get(row, "Assignee Email")),
            ..PlanTask::new(id, title)
        });
        plan.projects[pi].tasks.push(task);
    }
    move_subtasks_to_parents(&mut plan);
    shape_all(&mut plan);
    plan
}
