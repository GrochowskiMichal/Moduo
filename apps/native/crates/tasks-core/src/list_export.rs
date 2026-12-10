//! "Export view as CSV" (`list-export.ts` `tasksAsCsv`, TV-D14): the tasks the view shows, one
//! row each, in the view's order with each subtask right under its parent. Pure: the menu hands
//! the text to the app, which saves it.
//!
//! The traps: a due day is the day on this device (TV-D9), never the instant's UTC day; and lines
//! end in CRLF, as a spreadsheet expects (the app adds the UTF-8 byte-order mark when it writes).

use std::sync::Arc;

use std::collections::HashMap;

use jiff::tz::TimeZone;
use moduo_contracts::model::Task;
use moduo_contracts::task_rows::local_day_of;
use moduo_contracts::vocab::TaskStatusCategory;

use crate::time_report::{csv_line, decimal_hours};
use crate::upcoming::format_duration;

type TaskWords<'a> = Box<dyn Fn(&Task) -> Option<String> + 'a>;
type PersonWords<'a> = Box<dyn Fn(Option<&str>) -> Option<String> + 'a>;

/// What the export reads beside the tasks (`ListExportContext`).
pub struct ListExportContext<'a> {
    /// The project's name as the reader may see it ("Private project" otherwise).
    pub project_name: Box<dyn Fn(&str) -> String + 'a>,
    /// The assignee's name, or None when unassigned.
    pub assignee_name: PersonWords<'a>,
    /// The task's status name (the project's own), falling back to its category.
    pub status_name: Option<TaskWords<'a>>,
    /// "MOD-142", or None.
    pub handle_of: Option<TaskWords<'a>>,
    pub tz: TimeZone,
}

/// The category's words (`CATEGORY_WORDS`).
pub fn category_words(c: TaskStatusCategory) -> &'static str {
    match c {
        TaskStatusCategory::Backlog => "Backlog",
        TaskStatusCategory::Todo => "To do",
        TaskStatusCategory::InProgress => "In progress",
        TaskStatusCategory::Done => "Done",
        TaskStatusCategory::WontDo => "Won’t do",
    }
}

/// Tasks in the list's order, each subtask right under its parent when the parent is listed too.
pub fn nested(tasks: &[Arc<Task>]) -> Vec<(&Arc<Task>, usize)> {
    let ids: std::collections::HashSet<&str> = tasks.iter().map(|t| t.id.as_str()).collect();
    let mut children: HashMap<&str, Vec<&Arc<Task>>> = HashMap::new();
    for t in tasks {
        if let Some(p) = t.parent_id.as_deref().filter(|p| ids.contains(p)) {
            children.entry(p).or_default().push(t);
        }
    }
    fn walk<'t>(
        t: &'t Arc<Task>,
        d: usize,
        ch: &HashMap<&str, Vec<&'t Arc<Task>>>,
        out: &mut Vec<(&'t Arc<Task>, usize)>,
    ) {
        out.push((t, d));
        for c in ch.get(t.id.as_str()).into_iter().flatten() {
            walk(c, d + 1, ch, out);
        }
    }
    let mut out = Vec::new();
    for t in tasks {
        if t.parent_id.as_deref().is_none_or(|p| !ids.contains(p)) {
            walk(t, 0, &children, &mut out);
        }
    }
    out
}

fn title_of(t: &Task) -> &str {
    if t.title.is_empty() {
        "Untitled"
    } else {
        &t.title
    }
}

/// The CSV text (`tasksAsCsv`): a header, then one CRLF-ended line per task.
pub fn tasks_as_csv(tasks: &[Arc<Task>], ctx: &ListExportContext<'_>) -> String {
    let mut out = vec![csv_line(&[
        "ID",
        "Title",
        "Status",
        "Project",
        "Parent",
        "Assignee",
        "Due",
        "Priority",
        "Estimate",
        "Tracked hours",
        "Created",
        "Completed",
    ])];
    let title_by_id: HashMap<&str, &str> =
        tasks.iter().map(|t| (t.id.as_str(), title_of(t))).collect();
    for (task, _) in nested(tasks) {
        let status = ctx
            .status_name
            .as_ref()
            .and_then(|f| f(task))
            .unwrap_or_else(|| category_words(task.category()).to_string());
        let handle = ctx.handle_of.as_ref().and_then(|f| f(task));
        let parent = task
            .parent_id
            .as_deref()
            .map(|p| title_by_id.get(p).copied().unwrap_or(""))
            .unwrap_or("");
        let due = task
            .due_on
            .clone()
            .or_else(|| local_day_of(task.due_date.as_deref(), &ctx.tz))
            .unwrap_or_default();
        let cells = vec![
            handle.unwrap_or_else(|| task.id.clone()),
            title_of(task).to_string(),
            status,
            (ctx.project_name)(&task.bucket_id),
            parent.to_string(),
            (ctx.assignee_name)(task.assignee_id.as_deref()).unwrap_or_default(),
            due,
            task.priority
                .map(|p| p.as_str().to_string())
                .unwrap_or_default(),
            crate::estimate_of(task)
                .filter(|m| *m > 0)
                .map(format_duration)
                .unwrap_or_default(),
            if task.time_spent_seconds > 0 {
                decimal_hours(task.time_spent_seconds)
            } else {
                String::new()
            },
            local_day_of(Some(&task.created_at), &ctx.tz).unwrap_or_default(),
            local_day_of(task.completed_at.as_deref(), &ctx.tz).unwrap_or_default(),
        ];
        out.push(csv_line(&cells));
    }
    format!("{}\r\n", out.join("\r\n"))
}

/// The file's name (`fileStem` + ".csv"): the title in lower-case words joined by "-".
pub fn csv_file_name(title: &str) -> String {
    let mut stem = String::new();
    for c in title.to_lowercase().chars() {
        if c.is_ascii_alphanumeric() {
            stem.push(c);
        } else if !stem.ends_with('-') {
            stem.push('-');
        }
    }
    let stem: String = stem.trim_matches('-').chars().take(40).collect();
    let stem = stem.trim_end_matches('-');
    format!("{}.csv", if stem.is_empty() { "tasks" } else { stem })
}
