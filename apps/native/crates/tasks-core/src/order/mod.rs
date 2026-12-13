//! Manual order lives inside one project (`order.ts`, tasks-v3 §4, TV-U4).
//!
//! The trap: `tasks.position` is one key space that every project's manual order filters. A drag
//! writes a position only where the list on screen is one project's order (a project or the
//! Inbox) shown in Manual order; a view across projects never writes one.

pub mod live;
pub mod positions;
pub mod project;
pub mod reorder;
pub mod subtask;

/// Display → Order by (`TaskOrder`, `display.ts`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum TaskOrder {
    Manual,
    Due,
    Scheduled,
    Priority,
    Created,
    Updated,
    Title,
    Status,
    Id,
}

/// How a drag in a view treats the order.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DragOrder {
    /// One project's manual order: a reorder writes `position`.
    Manual,
    /// One project, sorted: a reorder is refused and asks to switch back.
    Sorted,
    /// Across projects: no reorder, and the view never writes a position.
    None,
}

/// Whether a scope lists one project's tasks (a project id or the Inbox).
pub fn has_manual_order(scope: &str) -> bool {
    !matches!(scope, "all" | "mine" | "today" | "upcoming" | "wontdo")
}

pub fn drag_order_for(scope: &str, order: TaskOrder) -> DragOrder {
    if !has_manual_order(scope) {
        DragOrder::None
    } else if order == TaskOrder::Manual {
        DragOrder::Manual
    } else {
        DragOrder::Sorted
    }
}

/// Whether the view shows the "Sorted by … · Back to manual order" line.
pub fn shows_sorted_note(scope: &str, order: TaskOrder) -> bool {
    drag_order_for(scope, order) == DragOrder::Sorted
}

/// "Sorted by due date"; None for Manual (TypeScript's type leaves Manual out).
pub fn sorted_by_label(order: TaskOrder) -> Option<String> {
    let what = match order {
        TaskOrder::Manual => return None,
        TaskOrder::Due => "due date",
        TaskOrder::Scheduled => "scheduled time",
        TaskOrder::Priority => "priority",
        TaskOrder::Created => "date created",
        TaskOrder::Updated => "last updated",
        TaskOrder::Title => "title",
        TaskOrder::Status => "status",
        TaskOrder::Id => "ID",
    };
    Some(format!("Sorted by {what}"))
}

/// The sorted note's action.
pub const BACK_TO_MANUAL_ORDER: &str = "Back to manual order";
