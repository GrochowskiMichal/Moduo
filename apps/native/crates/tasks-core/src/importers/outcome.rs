//! What a run says after (`import-dialog.tsx` DoneStep and PastImports): the done lines, the Undo
//! sentence, and your earlier runs as the pick step lists them. Words copied from the web app.

use serde_json::Value;

use super::run::ImportDone;
use super::sources::source_word_label;
use super::{count_words, plural};

/// What `imports_op_undo` answers.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub struct UndoCounts {
    pub tasks_removed: usize,
    pub tasks_kept: usize,
    pub sections_removed: usize,
    pub projects_removed: usize,
}

fn num(row: &Value, k: &str) -> usize {
    row.get(k).and_then(Value::as_u64).unwrap_or(0) as usize
}

impl UndoCounts {
    pub fn from_row(row: &Value) -> Self {
        Self {
            tasks_removed: num(row, "tasks_removed"),
            tasks_kept: num(row, "tasks_kept"),
            sections_removed: num(row, "sections_removed"),
            projects_removed: num(row, "projects_removed"),
        }
    }
}

/// "Moved 4 tasks to Recently deleted and 1 project · 1 task kept (changed since)".
pub fn undone_sentence(r: &UndoCounts) -> String {
    let mut parts = vec![format!(
        "Moved {} to Recently deleted",
        plural(r.tasks_removed, "task")
    )];
    if r.projects_removed > 0 {
        parts.push(plural(r.projects_removed, "project"));
    }
    let kept = if r.tasks_kept > 0 {
        format!(" · {} kept (changed since)", plural(r.tasks_kept, "task"))
    } else {
        String::new()
    };
    format!("{}{kept}", parts.join(" and "))
}

/// The done step's lines, in order. `names`: the projects made or filled.
pub fn done_lines(o: &ImportDone, names: &[String]) -> Vec<String> {
    let into = if names.is_empty() {
        String::new()
    } else {
        format!(
            " into {}",
            names
                .iter()
                .map(|n| format!("“{n}”"))
                .collect::<Vec<_>>()
                .join(", ")
        )
    };
    let made = &o.made;
    let mut lines = vec![if o.counts_unknown {
        format!("Imported{into}, but how many couldn't be read back. \"Your imports\" has the run and its Undo.")
    } else {
        let updated = if made.tasks_updated > 0 {
            format!(
                ", and updated {} from before",
                plural(made.tasks_updated, "task")
            )
        } else {
            String::new()
        };
        format!(
            "Imported {}{into}{updated}.",
            plural(made.tasks_created, "task")
        )
    }];
    if o.matched_earlier > 0 {
        let one = o.matched_earlier == 1;
        lines.push(format!(
            "{} {} already here from an earlier import: the file updated {}, place and status included.",
            plural(o.matched_earlier, "task"),
            if one { "was" } else { "were" },
            if one { "it" } else { "them" }
        ));
    }
    if o.comments > 0 {
        lines.push(format!("{} came along.", plural(o.comments, "comment")));
    }
    if o.unassigned > 0 {
        lines.push(format!("{} left unassigned.", plural(o.unassigned, "task")));
    }
    if o.tags_left_off > 0 {
        lines.push(format!(
            "{} came without tags (you can't make tags here).",
            plural(o.tags_left_off, "task")
        ));
    }
    if o.stopped {
        lines.push("Stopped part way: the rest of the file wasn't imported.".into());
    }
    lines
}

/// "2 tasks couldn’t be imported: No access." (None when nothing failed).
pub fn failed_line(o: &ImportDone) -> Option<String> {
    (o.failed > 0).then(|| {
        let why = o
            .first_error
            .as_ref()
            .map_or(".".to_string(), |e| format!(": {e}"));
        format!("{} couldn’t be imported{why}", plural(o.failed, "task"))
    })
}

/// One of your earlier runs (`imports` with its `import_rows`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PastImport {
    pub id: String,
    pub source: String,
    pub label: Option<String>,
    pub started_at: String,
    pub undone_at: Option<String>,
    /// Made through an app (an API key).
    pub key_id: Option<String>,
    /// Tasks it created.
    pub tasks_created: usize,
}

fn text(row: &Value, k: &str) -> Option<String> {
    row.get(k)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

/// Your runs, newest first, at most `limit`, each with the tasks it created.
pub fn past_imports(imports: &[Value], rows: &[Value], limit: usize) -> Vec<PastImport> {
    let mut runs: Vec<PastImport> = imports
        .iter()
        .map(|r| {
            let id = text(r, "id").unwrap_or_default();
            let tasks_created = rows
                .iter()
                .filter(|x| {
                    x.get("import_id").and_then(Value::as_str) == Some(id.as_str())
                        && x.get("entity_type").and_then(Value::as_str) == Some("task")
                        && x.get("action").and_then(Value::as_str) == Some("created")
                })
                .count();
            PastImport {
                id,
                source: text(r, "source").unwrap_or_default(),
                label: text(r, "label"),
                started_at: text(r, "started_at").unwrap_or_default(),
                undone_at: text(r, "undone_at"),
                key_id: text(r, "key_id"),
                tasks_created,
            }
        })
        .collect();
    runs.sort_by(|a, b| b.started_at.cmp(&a.started_at));
    runs.truncate(limit);
    runs
}

/// "Trello · Website launch · Oct 6 · 4 tasks · through an app" (the date as given: `day`).
pub fn past_import_line(run: &PastImport, day: &str) -> String {
    let label = run
        .label
        .as_ref()
        .map(|l| format!(" · {l}"))
        .unwrap_or_default();
    let app = if run.key_id.is_some() {
        " · through an app"
    } else {
        ""
    };
    format!(
        "{}{label} · {day} · {}{app}",
        source_word_label(&run.source),
        plural(run.tasks_created, "task")
    )
}

/// "Imported 1,200 of 2,000 tasks…".
pub fn progress_line(done: usize, total: usize) -> String {
    format!(
        "Imported {} of {}…",
        count_words(done.min(total)),
        plural(total, "task")
    )
}
