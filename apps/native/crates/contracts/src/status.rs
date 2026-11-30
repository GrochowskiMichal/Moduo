//! The hand-written readers (`vocabularies.ts` :86-196): the lax status readers know legacy
//! spellings and the words people write, and the open/closed rules.

use crate::vocab::{TaskStatus, TaskStatusCategory};

/// Lower-cased, with runs of spaces, apostrophes and dashes made one `sep` (underscores too when
/// `sep` is empty: `normalizeTaskStatusCategory`'s pattern has them, `normalizeTaskStatus`'s not).
fn squash(input: &str, sep: &str) -> String {
    let lower = input.trim().to_lowercase();
    let mut out = String::new();
    let mut last_sep = false;
    for ch in lower.chars() {
        if ch.is_whitespace()
            || matches!(ch, '\'' | '\u{2019}' | '-')
            || (ch == '_' && sep.is_empty())
        {
            if !last_sep {
                out.push_str(sep);
            }
            last_sep = true;
        } else {
            out.push(ch);
            last_sep = false;
        }
    }
    out
}

impl TaskStatus {
    /// Lax (`normalizeTaskStatus`): a value this build doesn't know reads as its nearest status;
    /// anything else as To do, so the row is never dropped.
    pub fn normalize(input: &str) -> Self {
        if let Some(s) = Self::parse(input) {
            return s;
        }
        let v = squash(input, "_");
        if let Some(s) = Self::parse(&v) {
            return s;
        }
        match v.as_str() {
            "wont_do" | "won_t_do" | "cancelled" | "canceled" => TaskStatus::Archived,
            "completed" | "complete" | "closed" => TaskStatus::Done,
            "started" | "in_review" => TaskStatus::InProgress,
            _ => TaskStatus::Todo,
        }
    }
}

impl TaskStatusCategory {
    /// Lax (`normalizeTaskStatusCategory`): the five tokens, the legacy column's values (archived →
    /// Won't do) and the words people write. Unknown reads as To do.
    pub fn normalize(input: &str) -> Self {
        if let Some(c) = Self::parse(input) {
            return c;
        }
        match squash(input, "").as_str() {
            "backlog" => TaskStatusCategory::Backlog,
            "inprogress" => TaskStatusCategory::InProgress,
            "done" => TaskStatusCategory::Done,
            "wontdo" | "archived" => TaskStatusCategory::WontDo,
            _ => match TaskStatus::normalize(input) {
                TaskStatus::Archived => TaskStatusCategory::WontDo,
                TaskStatus::Todo => TaskStatusCategory::Todo,
                TaskStatus::InProgress => TaskStatusCategory::InProgress,
                TaskStatus::Done => TaskStatusCategory::Done,
            },
        }
    }

    /// The legacy column's value (`legacyTaskStatus`).
    pub fn legacy_status(self) -> TaskStatus {
        match self {
            TaskStatusCategory::Backlog | TaskStatusCategory::Todo => TaskStatus::Todo,
            TaskStatusCategory::WontDo => TaskStatus::Archived,
            TaskStatusCategory::InProgress => TaskStatus::InProgress,
            TaskStatusCategory::Done => TaskStatus::Done,
        }
    }

    /// The word a status op is sent (`taskStatusWord`).
    pub fn status_word(self) -> &'static str {
        match self {
            TaskStatusCategory::Backlog => "backlog",
            other => other.legacy_status().as_str(),
        }
    }

    /// To do or In progress (Backlog is parked).
    pub fn is_open(self) -> bool {
        matches!(
            self,
            TaskStatusCategory::Todo | TaskStatusCategory::InProgress
        )
    }

    /// Done or Won't do.
    pub fn is_closed(self) -> bool {
        matches!(self, TaskStatusCategory::Done | TaskStatusCategory::WontDo)
    }

    /// A task's category: the stored one, else read from its legacy status (`taskCategoryOf`).
    pub fn of(status: &str, stored: Option<&str>) -> Self {
        stored.map_or_else(|| Self::normalize(status), Self::normalize)
    }
}
