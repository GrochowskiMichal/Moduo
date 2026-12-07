//! The List's lines that aren't task rows (`task-list-parts.tsx` :78-260, `task-meta.tsx`
//! `CompletedLine`; old `list_lines.rs`): a group's header with its mark and "+", the gap that
//! ends a group, the "Backlog · n" line, a project's "+ Add section" and the one
//! "N completed · Show" at the end. What each says and does is read here; the drawing draws it.
//!
//! The trap: Upcoming's "+" adds only in its days; Earlier offers "Move all…" instead, Later
//! nothing.

use moduo_tasks_core::statuses::status_group_of;
use moduo_tasks_core::GroupBy;
use moduo_ui::rune::{self, El};

use super::ListState;
use crate::facts::Glyph;
use crate::host::TasksHost;
use crate::layout::Item;
use crate::ui::{Ctx, TasksUi};

/// The mark before a group's name.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HeaderMark {
    /// Grouped by status: the status's glyph.
    Status(Glyph),
    /// Grouped by project: the project's dot (the drawing reads its hue from the bucket).
    Dot(String),
}

/// What a group header offers at its end.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HeaderAction {
    None,
    /// "+": a new task in this group (`label` is the button's accessible name).
    Add {
        label: String,
    },
    /// Upcoming's Earlier: "Move all…" over `count` tasks.
    MoveAll {
        count: usize,
    },
}

impl ListState {
    pub fn header_mark(&self, key: &str) -> Option<HeaderMark> {
        match self.effective_group_by() {
            GroupBy::Status => {
                let cat = status_group_of(key, &self.statuses)?.category;
                Some(HeaderMark::Status(Glyph::of(cat)))
            }
            GroupBy::Bucket => Some(HeaderMark::Dot(key.to_string())),
            _ => None,
        }
    }

    /// A group's quiet line after its name (Upcoming's days, All's areas).
    pub fn header_sub(&self, key: &str) -> Option<&str> {
        self.group_subs.get(key).map(String::as_str)
    }

    /// Upcoming's day line carries its own count; elsewhere the header shows it.
    pub fn header_shows_count(&self, key: &str) -> bool {
        !(self.place == "upcoming" && self.group_subs.contains_key(key))
    }

    pub fn header_action(&self, key: &str, count: usize, label: &str, ctx: &Ctx) -> HeaderAction {
        let upcoming = self.place == "upcoming";
        if !ctx.can_edit {
            return HeaderAction::None;
        }
        if upcoming && key == "earlier" {
            return HeaderAction::MoveAll { count };
        }
        if upcoming && key == "later" {
            return HeaderAction::None;
        }
        HeaderAction::Add {
            label: format!("Add a task to {label}"),
        }
    }
}

/// "N completed · Show" (or "· Hide"), and its accessible name ("N completed, show").
pub fn completed_words(count: usize, shown: bool) -> (String, String) {
    let words = format!("{count} completed");
    let (verb, word) = if shown {
        ("hide", "Hide")
    } else {
        ("show", "Show")
    };
    (format!("{words} · {word}"), format!("{words}, {verb}"))
}

/// The line for an item that isn't a task row.
pub fn line_view<S: TasksHost>(_t: &TasksUi, _item: &Item) -> El {
    // TODO(rune-port): draw (old `list_lines.rs` `line`).
    rune::text("line")
}
