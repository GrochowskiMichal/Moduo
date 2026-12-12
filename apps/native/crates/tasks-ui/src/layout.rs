//! What the List draws, in order (`task-list-view.tsx` :457-631): a header per group (when
//! grouped), the group's rows with their open subtasks under them, and the group's "Backlog · n"
//! line with its Backlog tasks once opened. Pure: the list keeps the state, this builds the items.
//!
//! The traps this file exists for:
//!   - **Everything starts open but Backlog** (grouped by status, the Backlog group is folded);
//!     a fold the person chose wins.
//!   - **The selection is never hidden**: a group, a Backlog line or a parent holding the cursor's
//!     task is shown open for it (a deep link into a folded group lands), without saving a fold.

use std::sync::Arc;

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use moduo_contracts::model::{ProjectStatus, Task};
use moduo_contracts::vocab::TaskStatusCategory;
use moduo_tasks_core::folds::FoldChoices;
use moduo_tasks_core::grouping::TaskGroup;
use moduo_tasks_core::statuses::status_group_of;

use crate::facts::RowFacts;

/// One line of the List.
#[derive(Clone)]
pub enum Item {
    Header {
        key: String,
        label: String,
        count: usize,
        folded: bool,
    },
    Task {
        facts: Rc<RowFacts>,
        depth: u8,
        /// Has subtasks, and whether they show.
        parent: Option<bool>,
    },
    Backlog {
        key: String,
        count: usize,
        shown: bool,
    },
    /// The gap that ends an open group (`pb-1`).
    End { key: String },
    /// A project's "+ Add section" line.
    AddSection,
    /// The list's one "N completed · Show" line.
    Completed { count: usize, shown: bool },
}

impl Item {
    /// A stable key for the virtual stack.
    pub fn key(&self) -> String {
        match self {
            Item::Header { key, .. } => format!("h:{key}"),
            Item::Task { facts, .. } => facts.id.clone(),
            Item::Backlog { key, .. } => format!("b:{key}"),
            Item::End { key } => format!("e:{key}"),
            Item::AddSection => "add-section".into(),
            Item::Completed { .. } => "completed".into(),
        }
    }

    pub fn task_id(&self) -> Option<&str> {
        match self {
            Item::Task { facts, .. } => Some(facts.id.as_ref()),
            _ => None,
        }
    }
}

/// What the items are built from.
pub struct LayoutInput<'a> {
    pub groups: &'a [TaskGroup],
    pub grouped: bool,
    pub status_grouping: bool,
    /// A header counts its open tasks (React's `groupCount`); a status or section group counts
    /// all of them.
    pub count_open: bool,
    pub statuses: &'a [ProjectStatus],
    /// A task's row facts by id (a lookup, so a cursor move copies no map of every task).
    pub facts: &'a dyn Fn(&str) -> Option<Rc<RowFacts>>,
    /// Subtasks under each listed parent, in order.
    pub children: &'a HashMap<String, Vec<String>>,
    pub folds: &'a FoldChoices,
    pub expanded: &'a HashSet<String>,
    pub open_backlogs: &'a HashSet<String>,
    /// What the cursor opens (`reveal_of`): the cursor itself is no input, so a move that opens
    /// nothing lays nothing out again.
    pub reveal: &'a Reveal,
    /// A project the person may edit, grouped by section: it ends with "+ Add section".
    pub add_section: bool,
    /// Completed tasks Display hides, and whether the end line shows them.
    pub completed: (usize, bool),
}

fn is_backlog(t: &Task) -> bool {
    t.category() == TaskStatusCategory::Backlog
}

/// Whether a group starts folded (before the person's choice).
pub fn default_folded(key: &str, status_grouping: bool, statuses: &[ProjectStatus]) -> bool {
    status_grouping
        && status_group_of(key, statuses).is_some_and(|g| g.category == TaskStatusCategory::Backlog)
}

/// What the cursor opens in the layout, besides what the person chose: the folded group holding
/// its row, the closed Backlog line holding it, and the parent it is a subtask of. A cursor move
/// that changes none of these leaves the items as they are.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Reveal {
    /// A group folded by choice (or by default) that holds the cursor's row.
    pub group: Option<String>,
    /// A group whose closed "Backlog · n" line holds the cursor's row.
    pub backlog: Option<String>,
    /// The parent whose subtasks hold the cursor (when they aren't open already).
    pub parent: Option<String>,
}

/// What `reveal_of` reads besides the cursor.
pub struct RevealInput<'a> {
    pub groups: &'a [TaskGroup],
    pub status_grouping: bool,
    pub statuses: &'a [ProjectStatus],
    pub children: &'a HashMap<String, Vec<String>>,
    pub folds: &'a FoldChoices,
    pub expanded: &'a HashSet<String>,
    pub open_backlogs: &'a HashSet<String>,
    /// A listed task's row (its parent and status).
    pub task: &'a dyn Fn(&str) -> Option<Arc<Task>>,
}

/// What the cursor opens (see [`Reveal`]): only a folded group's, a Backlog task's or a subtask's
/// cursor looks further than its own row.
pub fn reveal_of(cursor: Option<&str>, i: &RevealInput) -> Reveal {
    let Some(c) = cursor else {
        return Reveal::default();
    };
    // The cursor's top-level row: its parent when it is one of a listed parent's subtasks.
    let top = (i.task)(c)
        .and_then(|t| t.parent_id.clone())
        .filter(|p| i.children.get(p).is_some_and(|k| k.iter().any(|x| x == c)))
        .unwrap_or_else(|| c.to_string());
    let holds = |g: &TaskGroup| g.tasks.iter().any(|t| t.id == top);
    let group = i
        .groups
        .iter()
        .filter(|g| {
            i.folds
                .get(&g.key)
                .copied()
                .unwrap_or_else(|| default_folded(&g.key, i.status_grouping, i.statuses))
        })
        .find(|g| holds(g))
        .map(|g| g.key.clone());
    let backlog = (!i.status_grouping && (i.task)(&top).is_some_and(|t| is_backlog(&t)))
        .then(|| {
            i.groups
                .iter()
                .filter(|g| !i.open_backlogs.contains(&g.key))
                .find(|g| holds(g))
                .map(|g| g.key.clone())
        })
        .flatten();
    let parent = (top != c && !i.expanded.contains(&top)).then_some(top);
    Reveal {
        group,
        backlog,
        parent,
    }
}

/// The items, in order.
pub fn layout(i: &LayoutInput) -> Vec<Item> {
    let r = i.reveal;
    let mut out = Vec::new();
    let push_task = |out: &mut Vec<Item>, t: &Task| {
        let Some(f) = (i.facts)(&t.id) else { return };
        let kids = i.children.get(&t.id).filter(|k| !k.is_empty());
        let open = kids.is_some()
            && (i.expanded.contains(&t.id) || r.parent.as_deref() == Some(t.id.as_str()));
        out.push(Item::Task {
            facts: f,
            depth: 0,
            parent: kids.map(|_| open),
        });
        if open {
            for k in kids.into_iter().flatten() {
                if let Some(kf) = (i.facts)(k) {
                    out.push(Item::Task {
                        facts: kf,
                        depth: 1,
                        parent: None,
                    });
                }
            }
        }
    };
    for g in i.groups {
        let holds_cursor = r.group.as_deref() == Some(g.key.as_str());
        let chosen = i
            .folds
            .get(&g.key)
            .copied()
            .unwrap_or_else(|| default_folded(&g.key, i.status_grouping, i.statuses));
        let folded = chosen && !holds_cursor;
        if i.grouped {
            out.push(Item::Header {
                key: g.key.clone(),
                label: g.label.clone(),
                count: if i.count_open {
                    g.tasks.iter().filter(|t| t.category().is_open()).count()
                } else {
                    g.tasks.len()
                },
                folded,
            });
        }
        if folded {
            continue;
        }
        let (backlog, rest): (Vec<&Arc<Task>>, Vec<&Arc<Task>>) = if i.status_grouping {
            (Vec::new(), g.tasks.iter().collect())
        } else {
            g.tasks.iter().partition(|t| is_backlog(t))
        };
        for t in rest {
            push_task(&mut out, t);
        }
        out.push(Item::End { key: g.key.clone() });
        if !backlog.is_empty() {
            let shown =
                i.open_backlogs.contains(&g.key) || r.backlog.as_deref() == Some(g.key.as_str());
            out.push(Item::Backlog {
                key: g.key.clone(),
                count: backlog.len(),
                shown,
            });
            if shown {
                for t in backlog {
                    push_task(&mut out, t);
                }
            }
        }
    }
    // An empty place says so (its empty state); the end lines follow rows only.
    let rows = out.iter().any(|x| {
        matches!(
            x,
            Item::Task { .. } | Item::Backlog { .. } | Item::Header { .. }
        )
    });
    if !rows && i.completed.0 == 0 {
        return Vec::new();
    }
    if i.add_section {
        out.push(Item::AddSection);
    }
    if i.completed.0 > 0 {
        out.push(Item::Completed {
            count: i.completed.0,
            shown: i.completed.1,
        });
    }
    out
}
