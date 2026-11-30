//! Todoist's project CSV (`todoist.ts`): one row per item, TYPE `task` · `section` · `note` (a comment
//! on the task above), INDENT 1–4 for subtasks, labels written into the title as "@label", PRIORITY
//! 1 (the highest) to 4 (none), DATE in words, DURATION in minutes, DEADLINE a date. The file is one
//! project, named after the file. Todoist writes no task ids, so a task's key is a hash of where it
//! sits and what it's called (a re-run of the same file finds it again).

use std::collections::HashMap;
use std::sync::LazyLock;

use jiff::ZonedDateTime;
use moduo_contracts::vocab::PriorityLevel;
use regex::Regex;

use super::asana::without_ext;
use super::csv::{header_has, parse_csv, CsvColumns};
use super::dates::{words_due, WordsDue};
use super::plan::{
    add_section, bump, clean_tags, clip_description, empty_plan, hash_text, keep_comments,
    person_from, plan_task, project_named, shape_project_tasks, ImportPlan, NoteKind, PlanComment,
    PlanTask, SkipReason,
};
use super::sources::ImportSource;

pub const TODOIST_COLUMNS: [&str; 4] = ["TYPE", "CONTENT", "PRIORITY", "INDENT"];

pub fn looks_like_todoist(header: &[String]) -> bool {
    header_has(header, &TODOIST_COLUMNS)
}

static LABEL: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(^|\s)@([\p{L}\p{N}_\-./]+)").unwrap());
static USER_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s*\(\d+\)\s*$").unwrap());
static COPY_NO: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s*\(\d+\)$").unwrap());

/// "Read chapter 1 @reading @week1" → title and labels.
pub fn split_labels(content: &str) -> (String, Vec<String>) {
    let mut labels = Vec::new();
    let stripped = LABEL.replace_all(content, |c: &regex::Captures<'_>| {
        labels.push(c[2].to_string());
        c[1].to_string()
    });
    (
        stripped.split_whitespace().collect::<Vec<_>>().join(" "),
        labels,
    )
}

fn priority(word: &str) -> Option<PriorityLevel> {
    match word {
        "1" => Some(PriorityLevel::High),
        "2" => Some(PriorityLevel::Medium),
        "3" => Some(PriorityLevel::Low),
        _ => None,
    }
}

fn lead_int(s: &str) -> Option<i64> {
    let digits: String = s.trim().chars().take_while(char::is_ascii_digit).collect();
    digits.parse().ok()
}

pub fn read_todoist(text: &str, file_name: &str, now: &ZonedDateTime) -> ImportPlan {
    let base = without_ext(file_name, ".csv");
    let base = COPY_NO.replace(&base, "").replace('_', " ");
    let base = base.trim();
    let project_name = if base.is_empty() { "Todoist" } else { base }.to_string();
    let mut plan = empty_plan(ImportSource::Todoist, &project_name);
    let table = parse_csv(text);
    let col = CsvColumns::new(&table.header);
    let pi = project_named(&mut plan, &project_name);
    let mut section: Option<String> = None;
    // The open task at each indent (1-based), by index into the project's tasks.
    let mut stack: Vec<Option<usize>> = Vec::new();
    let mut last: Option<usize> = None;
    let mut seen: HashMap<String, usize> = HashMap::new();
    let mut project_notes: Vec<String> = Vec::new();
    for row in &table.rows {
        let kind = col.get(row, "TYPE").to_lowercase();
        let content = col.get(row, "CONTENT");
        if kind == "section" {
            section = add_section(&mut plan.projects[pi], content);
            stack.clear();
            last = None;
            continue;
        }
        if kind == "note" {
            if content.is_empty() {
                continue;
            }
            let author = USER_ID.replace(col.get(row, "AUTHOR"), "").into_owned();
            let comment = PlanComment {
                author: (!author.is_empty()).then_some(author),
                on: None,
                text: content.into(),
            };
            match last {
                Some(i) => plan.projects[pi].tasks[i].comments.push(comment),
                None => project_notes.push(content.into()),
            }
            continue;
        }
        if kind != "task" {
            continue;
        }
        let (title, labels) = split_labels(content);
        if title.is_empty() {
            bump(&mut plan.skipped, SkipReason::Untitled, 1);
            continue;
        }
        let indent = lead_int(col.get(row, "INDENT"))
            .filter(|&n| n != 0)
            .unwrap_or(1)
            .clamp(1, 4) as usize;
        let parent = if indent > 1 {
            stack.get(indent - 2).copied().flatten()
        } else {
            None
        };
        let (parent_title, parent_key) = parent
            .map(|i| {
                (
                    plan.projects[pi].tasks[i].title.clone(),
                    Some(plan.projects[pi].tasks[i].key.clone()),
                )
            })
            .unwrap_or_default();
        // The file is one project, so its name (which a re-download renames) stays out of the key.
        let place = [
            section.clone().unwrap_or_default(),
            parent_title,
            title.clone(),
        ]
        .join("␟");
        let nth = {
            let n = seen.entry(place.clone()).or_default();
            *n += 1;
            *n
        };
        let mut description: Vec<String> = Vec::new();
        let desc = col.get(row, "DESCRIPTION");
        if !desc.is_empty() {
            description.push(desc.into());
        }
        let (mut due_on, mut due_time, mut recurrence) = (None, None, None);
        let date_words = col.get(row, "DATE");
        if !date_words.is_empty() {
            match words_due(date_words, now) {
                WordsDue::Date { due, recurrence: r } => {
                    due_on = Some(due.due_on);
                    due_time = due.due_time;
                    recurrence = r.map(|b| *b);
                }
                WordsDue::Text { repeat } => {
                    let head = if repeat {
                        "Repeats in Todoist"
                    } else {
                        "Date in Todoist"
                    };
                    description.push(format!("{head}: {date_words}"));
                    let note = if repeat {
                        NoteKind::RepeatAsText
                    } else {
                        NoteKind::DateAsText
                    };
                    bump(&mut plan.notes, note, 1);
                }
                WordsDue::None => {}
            }
        }
        let deadline = col.get(row, "DEADLINE");
        if !deadline.is_empty() {
            match words_due(deadline, now) {
                WordsDue::Date {
                    due,
                    recurrence: None,
                } if due_on.is_none() => due_on = Some(due.due_on),
                _ => description.push(format!("Deadline in Todoist: {deadline}")),
            }
        }
        let minutes = lead_int(col.get(row, "DURATION")).unwrap_or(0);
        let per_day = col.get(row, "DURATION_UNIT").eq_ignore_ascii_case("day");
        let responsible = USER_ID.replace(col.get(row, "RESPONSIBLE"), "");
        let task = plan_task(PlanTask {
            parent_key,
            description: clip_description(&description.join("\n\n")),
            section: section.clone(),
            due_on,
            due_time,
            recurrence,
            priority: priority(col.get(row, "PRIORITY")),
            // A day of work counts as eight hours.
            estimate_minutes: (minutes > 0).then_some(if per_day {
                minutes * 480
            } else {
                minutes
            }),
            tags: clean_tags(&labels),
            // "Alex Kim (51882011)": the name, without Todoist's user id.
            assignee: person_from(&responsible, ""),
            ..PlanTask::new(
                &format!("todoist-{}", hash_text(&format!("{place}␟{nth}"))),
                &title,
            )
        });
        plan.projects[pi].tasks.push(task);
        let at = plan.projects[pi].tasks.len() - 1;
        stack.truncate(indent - 1);
        stack.resize(indent - 1, None);
        stack.push(Some(at));
        last = Some(at);
    }
    let project = &mut plan.projects[pi];
    for t in &mut project.tasks {
        t.comments = keep_comments(&mut plan.notes, std::mem::take(&mut t.comments));
    }
    if !project_notes.is_empty() {
        project.description = clip_description(&project_notes.join("\n\n"));
    }
    shape_project_tasks(&mut plan.notes, project);
    if project.tasks.is_empty() {
        plan.projects.clear();
    }
    plan
}
