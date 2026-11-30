//! Linear's issue CSV (`linear.ts`): one row per issue. An issue's key is its ID ("ENG-123",
//! findable after import); its Linear project is the Moduo project (issues without one go to a
//! project named after their team), its project milestone the section, its workflow state a status
//! with the category the state's own columns say. "Parent issue" makes subtasks; estimates are
//! points, which Moduo doesn't keep.

use moduo_contracts::vocab::TaskStatusCategory;

use super::asana::without_ext;
use super::csv::{header_has, parse_csv, CsvColumns};
use super::dates::iso_day;
use super::plan::{
    add_section, add_status, bump, category_from_name, clean_tags, clip_description, due_or_text,
    empty_plan, move_subtasks_to_parents, person_from, plan_task, priority_of, project_named,
    shape_all, ImportPlan, NoteKind, PlanTask, SkipReason,
};
use super::sources::ImportSource;

pub const LINEAR_COLUMNS: [&str; 4] = ["ID", "Team", "Title", "Status"];

pub fn looks_like_linear(header: &[String]) -> bool {
    header_has(header, &LINEAR_COLUMNS) && header_has(header, &["Parent issue"])
}

fn or<'a>(a: &'a str, b: &'a str) -> &'a str {
    if a.is_empty() {
        b
    } else {
        a
    }
}

pub fn read_linear(text: &str, file_name: &str) -> ImportPlan {
    let mut plan = empty_plan(ImportSource::Linear, &without_ext(file_name, ".csv"));
    let table = parse_csv(text);
    let col = CsvColumns::new(&table.header);
    for row in &table.rows {
        let (id, title) = (col.get(row, "ID"), col.get(row, "Title"));
        if id.is_empty() {
            continue;
        }
        if title.is_empty() {
            bump(&mut plan.skipped, SkipReason::Untitled, 1);
            continue;
        }
        if !col.get(row, "Archived").is_empty() {
            bump(&mut plan.skipped, SkipReason::Archived, 1);
            continue;
        }
        let pi = project_named(
            &mut plan,
            or(or(col.get(row, "Project"), col.get(row, "Team")), "Linear"),
        );
        let state = or(col.get(row, "Status"), "Todo");
        let category = if !col.get(row, "Canceled").is_empty() {
            TaskStatusCategory::WontDo
        } else if !col.get(row, "Completed").is_empty() {
            TaskStatusCategory::Done
        } else {
            category_from_name(state).unwrap_or(if col.get(row, "Started").is_empty() {
                TaskStatusCategory::Todo
            } else {
                TaskStatusCategory::InProgress
            })
        };
        let status = add_status(&mut plan.projects[pi], state, category);
        let section = add_section(&mut plan.projects[pi], col.get(row, "Project Milestone"));
        let (priority, tag) = priority_of(col.get(row, "Priority"));
        let mut labels: Vec<String> = col
            .get(row, "Labels")
            .split(',')
            .map(|l| l.trim().to_string())
            .collect();
        labels.extend(tag);
        if !col.get(row, "Estimate").is_empty() {
            bump(&mut plan.notes, NoteKind::EstimateDropped, 1);
        }
        let (due_on, description) = due_or_text(
            &mut plan,
            col.get(row, "Due Date"),
            iso_day,
            clip_description(col.get(row, "Description")),
        );
        let parent = col.get(row, "Parent issue");
        let task = plan_task(PlanTask {
            parent_key: (!parent.is_empty()).then(|| parent.to_string()),
            description,
            section,
            status,
            category,
            due_on,
            priority,
            tags: clean_tags(&labels),
            assignee: person_from(col.get(row, "Assignee"), ""),
            ..PlanTask::new(id, title)
        });
        plan.projects[pi].tasks.push(task);
    }
    move_subtasks_to_parents(&mut plan);
    shape_all(&mut plan);
    plan
}
