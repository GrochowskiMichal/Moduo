//! Display → Order by (\`orderTasks\`, \`nextHeaderSort\`).

use std::sync::Arc;

use std::cmp::Ordering;

use jiff::Timestamp;
use moduo_contracts::model::Task;
use moduo_contracts::vocab::PriorityLevel;

use super::OrderDirection;
use crate::order::TaskOrder;
use crate::statuses::{status_key_of, StatusKey};

fn time(iso: Option<&str>) -> Option<i64> {
    iso.and_then(|s| s.parse::<Timestamp>().ok())
        .map(|t| t.as_millisecond())
}

/// Each order's key in its natural direction (smaller first); None sorts last either way.
fn sort_key(order: TaskOrder, t: &Task) -> Option<i64> {
    match order {
        TaskOrder::Due => time(t.due_date.as_deref()),
        TaskOrder::Scheduled => time(t.scheduled_at.as_deref()),
        TaskOrder::Priority => t.priority.map(|p| match p {
            PriorityLevel::High => 0,
            PriorityLevel::Medium => 1,
            PriorityLevel::Low => 2,
        }),
        TaskOrder::Created => time(Some(&t.created_at)).map(|x| -x),
        TaskOrder::Updated => time(Some(&t.updated_at)).map(|x| -x),
        TaskOrder::Status => Some(match status_key_of(t) {
            StatusKey::InProgress => 0,
            StatusKey::Todo => 1,
            StatusKey::Done => 2,
            StatusKey::Archived => 3,
            StatusKey::Backlog => 4,
        }),
        TaskOrder::Id => t.number,
        TaskOrder::Manual | TaskOrder::Title => None,
    }
}

/// Case-insensitive, numbers in number order ("step 2" before "Step 10").
pub fn compare_titles(a: &str, b: &str) -> Ordering {
    let a: Vec<char> = a.to_lowercase().chars().collect();
    let b: Vec<char> = b.to_lowercase().chars().collect();
    let (mut i, mut j) = (0, 0);
    while i < a.len() && j < b.len() {
        if a[i].is_ascii_digit() && b[j].is_ascii_digit() {
            let si = i;
            while i < a.len() && a[i].is_ascii_digit() {
                i += 1;
            }
            let sj = j;
            while j < b.len() && b[j].is_ascii_digit() {
                j += 1;
            }
            let x: String = a[si..i]
                .iter()
                .collect::<String>()
                .trim_start_matches('0')
                .to_string();
            let y: String = b[sj..j]
                .iter()
                .collect::<String>()
                .trim_start_matches('0')
                .to_string();
            let c = x.len().cmp(&y.len()).then_with(|| x.cmp(&y));
            if c != Ordering::Equal {
                return c;
            }
        } else {
            let c = a[i].cmp(&b[j]);
            if c != Ordering::Equal {
                return c;
            }
            i += 1;
            j += 1;
        }
    }
    (a.len() - i).cmp(&(b.len() - j))
}

fn compare(order: TaskOrder, dir: OrderDirection, a: &Task, b: &Task) -> Ordering {
    let flip = |o: Ordering| {
        if dir == OrderDirection::Desc {
            o.reverse()
        } else {
            o
        }
    };
    if order == TaskOrder::Title {
        let (x, y) = (a.title.trim(), b.title.trim());
        return match (x.is_empty(), y.is_empty()) {
            (true, true) => Ordering::Equal,
            (true, false) => Ordering::Greater,
            (false, true) => Ordering::Less,
            _ => flip(compare_titles(x, y)),
        };
    }
    match (sort_key(order, a), sort_key(order, b)) {
        (None, None) => Ordering::Equal,
        (None, _) => Ordering::Greater,
        (_, None) => Ordering::Less,
        (Some(x), Some(y)) => flip(x.cmp(&y)),
    }
}

/// Display → Order by's compare of two tasks (`order_tasks` sorts by it, stable): the List's
/// catch-up places a changed row with it.
pub fn compare_tasks(order: TaskOrder, dir: OrderDirection, a: &Task, b: &Task) -> Ordering {
    compare(order, dir, a, b)
}

/// Orders tasks for Display → Order by. Manual keeps the incoming order; the rest are stable
/// (ties keep it), and a task without the value sorts last whichever way the sort runs.
pub fn order_tasks(tasks: &[Arc<Task>], order: TaskOrder, dir: OrderDirection) -> Vec<Arc<Task>> {
    let mut out = tasks.to_vec();
    if order != TaskOrder::Manual {
        out.sort_by(|a, b| compare(order, dir, a, b));
    }
    out
}

/// A sort as the Detailed headers set it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct HeaderSort {
    pub order: TaskOrder,
    pub order_dir: OrderDirection,
}

/// A Detailed column header clicked: another column → it, ascending; ascending → descending;
/// descending → the view's own order.
pub fn next_header_sort(
    current: HeaderSort,
    column: TaskOrder,
    view_default: TaskOrder,
) -> HeaderSort {
    if current.order != column {
        HeaderSort {
            order: column,
            order_dir: OrderDirection::Asc,
        }
    } else if current.order_dir == OrderDirection::Asc {
        HeaderSort {
            order: column,
            order_dir: OrderDirection::Desc,
        }
    } else {
        HeaderSort {
            order: view_default,
            order_dir: OrderDirection::Asc,
        }
    }
}
