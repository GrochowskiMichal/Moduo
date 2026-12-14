//! Moving a subtask among its parent's subtasks (`subtask-order.ts`, `dnd/drop-mode.ts`
//! `positionNextTo`).
//!
//! The trap: each list is a filter of the one position order across every project, so the new key
//! is minted next to the target in that whole order, never among the siblings alone, or it could
//! equal a task the siblings' list doesn't show.

use crate::order::positions::{between_positions, Positioned};

/// Which side of the reference row.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Edge {
    Before,
    After,
}

/// A key right next to `ref_id` among every task (`positionNextTo`). A neighbour with the
/// reference's own key (a legacy tie) is skipped for the nearest different one.
pub fn position_next_to<P: Positioned>(
    all_by_position: &[P],
    ref_id: &str,
    edge: Edge,
    moving_id: &str,
) -> Option<String> {
    let rest: Vec<&P> = all_by_position
        .iter()
        .filter(|t| t.id() != moving_id)
        .collect();
    let i = rest.iter().position(|t| t.id() == ref_id)?;
    let at = rest[i].position();
    match edge {
        Edge::Before => {
            let lower = rest[..i]
                .iter()
                .rev()
                .find(|t| t.position() < at)
                .map(|t| t.position());
            Some(between_positions(lower, Some(at)))
        }
        Edge::After => {
            let upper = rest[i + 1..]
                .iter()
                .find(|t| t.position() > at)
                .map(|t| t.position());
            Some(between_positions(Some(at), upper))
        }
    }
}

/// The key that puts `moving_id` at `to_index` among `siblings` (ids in order), or None when it
/// wouldn't move (`subtaskPositionAt`).
pub fn subtask_position_at<P: Positioned>(
    all_by_position: &[P],
    siblings: &[&str],
    moving_id: &str,
    to_index: i64,
) -> Option<String> {
    let from = siblings.iter().position(|id| *id == moving_id)?;
    let to = usize::try_from(to_index).ok()?;
    let target = siblings.get(to)?;
    if to == from {
        return None;
    }
    let edge = if to < from { Edge::Before } else { Edge::After };
    position_next_to(all_by_position, target, edge, moving_id)
}
