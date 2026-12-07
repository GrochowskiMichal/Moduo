//! The List's states (`task-view-states.tsx`: `TaskListSkeleton` :55-81, `TasksEmptyScope` :134;
//! `truncation-notice.tsx`; old `states.rs`): still rows while loading, the empty place, the
//! "Showing N of M" strip, the "Backlog · n" line and "No tasks match". The words live here; the
//! drawing draws them.
//!
//! The traps this file exists for:
//!   - **Not loaded is not empty**: before the first answer the List says it is loading and never
//!     "No tasks"; only a loaded place with no rows names itself as empty.
//!   - **A read cut at its ceiling is never silent** (SCALE-1): the strip offers no remedy, since
//!     search and filters run over what's loaded and could not reach the missing rows.

use moduo_sync_kernel::collection::Truncation;
use moduo_ui::rune::{self, El};

use crate::host::TasksHost;
use crate::ui::TasksUi;

/// The skeleton's eight title bars, as fractions of the row (`LIST_ROWS`).
pub const ROWS: [f32; 8] = [
    3. / 5.,
    1. / 2.,
    2. / 3.,
    5. / 12.,
    3. / 5.,
    1. / 2.,
    2. / 3.,
    5. / 12.,
];

/// The skeleton's accessible name.
pub const LOADING: &str = "Loading tasks";

/// What an empty place says: (title, hint).
pub fn empty_words(title: &str) -> (String, Option<&'static str>) {
    if title == "Upcoming" {
        return (
            "Nothing dated yet".into(),
            Some("Tasks with a due date or a work session show here, by day."),
        );
    }
    (format!("No tasks in {title}"), None)
}

/// `1234567` as `1,234,567` (`toLocaleString` in en).
fn grouped(n: usize) -> String {
    let s = n.to_string();
    let mut out = String::with_capacity(s.len() + s.len() / 3);
    for (i, c) in s.chars().enumerate() {
        if i > 0 && (s.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(c);
    }
    out
}

/// `describeTruncation` (`lib/paged-select.ts`).
pub fn describe_truncation(t: &Truncation) -> String {
    match t.total {
        None => format!("{} {} (of more)", grouped(t.shown), t.scope),
        Some(total) => format!("{} of {} {}", grouped(t.shown), grouped(total), t.scope),
    }
}

/// The strip's sentence, or `None` when everything loaded.
pub fn truncation_text(truncated: &[Truncation]) -> Option<String> {
    if truncated.is_empty() {
        return None;
    }
    let shown: Vec<String> = truncated.iter().map(describe_truncation).collect();
    Some(format!(
        "Showing {}. This workspace is bigger than one load \u{2014} the rest isn\u{2019}t on screen yet.",
        shown.join(" \u{b7} ")
    ))
}

/// The "Backlog · n" line: its words and accessible name.
pub fn backlog_words(count: usize, shown: bool) -> (String, String) {
    let label = format!(
        "Backlog, {count} {}, {}",
        if count == 1 { "task" } else { "tasks" },
        if shown { "hide" } else { "show" }
    );
    (format!("Backlog · {count}"), label)
}

/// "No tasks match"'s description: how many the filters hide (none when it is search alone).
pub fn no_match_description(hidden: usize, filters: usize) -> Option<String> {
    (hidden > 0).then(|| {
        format!(
            "{hidden} hidden by {}",
            if filters > 1 {
                format!("{filters} filters")
            } else {
                "the filter".into()
            }
        )
    })
}

pub fn skeleton_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `states.rs` `skeleton`).
    rune::text(LOADING)
}

pub fn empty_scope_view<S: TasksHost>(
    _t: &TasksUi,
    _title: &str,
    _capture: bool,
    _add_section: bool,
) -> El {
    // TODO(rune-port): draw (old `states.rs` `empty_scope`, `empty_place`).
    rune::text("empty")
}

pub fn truncation_strip_view<S: TasksHost>(_t: &TasksUi, _truncated: &[Truncation]) -> El {
    // TODO(rune-port): draw (old `states.rs` `truncation_strip`).
    rune::text("truncated")
}

pub fn backlog_line_view<S: TasksHost>(
    _t: &TasksUi,
    _key: &str,
    _count: usize,
    _shown: bool,
) -> El {
    // TODO(rune-port): draw (old `states.rs` `backlog_line`).
    rune::text("backlog")
}

pub fn no_match_view<S: TasksHost>(_t: &TasksUi, _hidden: usize, _filters: usize) -> El {
    // TODO(rune-port): draw (old `states.rs` `no_match`).
    rune::text("No tasks match")
}
