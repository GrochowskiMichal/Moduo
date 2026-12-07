//! A task row's words and marks (old `row.rs`; `task-row.tsx`, `task-meta.tsx`): its element id,
//! its status glyph's tone, and the quiet marks after the title in their fixed order. Read from
//! `RowFacts`, so the List's rows and the Board's cards say the same; the drawing draws them.
//!
//! The trap: the counts give way whole from their start when short of room (React's
//! `COUNTS_FROM_END`, MOD-138), so their order here is the order they read in.

use moduo_tokens::Token;
use moduo_ui::rune::{self, El};
use moduo_ui::IconName;

use crate::facts::{Glyph, RowFacts};
use crate::host::TasksHost;
use crate::ui::TasksUi;

/// The row's element id: `task-<id>`, its parts `task-<id>-title`, `task-<id>-glyph`.
pub fn row_id(task_id: &str) -> String {
    format!("task-{task_id}")
}

/// A category glyph's tone (`glyphTone`: Done's check the accent's, Backlog and Won't do the
/// quietest).
pub fn status_tone(glyph: Glyph) -> Token {
    match glyph {
        Glyph::Backlog | Glyph::WontDo => Token::SubtleForeground,
        Glyph::Todo | Glyph::InProgress => Token::MutedForeground,
        Glyph::Done => Token::Primary,
    }
}

/// One quiet mark after the title (`MetaCount`): its id, accessible name, icon and figures.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RowMark {
    pub id: String,
    pub label: String,
    pub icon: IconName,
    pub value: Option<String>,
}

fn plural(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

/// The marks after the title, in their fixed order: tags, files, comments, subtasks, Blocked,
/// Waiting, Repeats. (The agent's mark comes first and is the agent surface's.)
pub fn row_marks(f: &RowFacts) -> Vec<RowMark> {
    let id = row_id(&f.id);
    let mark = |part: &str, label: String, icon: IconName, value: Option<String>| RowMark {
        id: format!("{id}-{part}"),
        label,
        icon,
        value,
    };
    let mut marks = Vec::new();
    if !f.tags.is_empty() {
        let n = f.tags.len();
        let label = format!("{}: {}", plural(n, "tag", "tags"), f.tags.join(", "));
        marks.push(mark("tags", label, IconName::Tag, Some(n.to_string())));
    }
    if f.attachments > 0 {
        let n = f.attachments;
        let label = plural(n, "file", "files");
        marks.push(mark(
            "files",
            label,
            IconName::Paperclip,
            Some(n.to_string()),
        ));
    }
    if f.comments > 0 {
        let n = f.comments;
        let label = plural(n, "comment", "comments");
        marks.push(mark(
            "comments",
            label,
            IconName::MessageSquare,
            Some(n.to_string()),
        ));
    }
    if let Some((done, total)) = f.progress {
        marks.push(mark(
            "subtasks",
            format!("{done} of {total} subtasks done"),
            IconName::ListTree,
            Some(format!("{done}/{total}")),
        ));
    }
    if f.blocked {
        marks.push(mark(
            "blocked",
            "Blocked".into(),
            IconName::CircleDashed,
            None,
        ));
    }
    if f.waiting {
        marks.push(mark("waiting", "Waiting".into(), IconName::Hourglass, None));
    }
    if f.repeats {
        marks.push(mark("repeats", "Repeats".into(), IconName::Repeat, None));
    }
    marks
}

/// One task row (glyph, title, marks, the columns' cells).
pub fn task_row_view<S: TasksHost>(_t: &TasksUi, _facts: &RowFacts, _depth: usize) -> El {
    // TODO(rune-port): draw (old `row.rs` `task_row`, `row_extras.rs` `with_picker`).
    rune::text("row")
}
