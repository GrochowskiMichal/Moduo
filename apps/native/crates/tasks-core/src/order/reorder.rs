//! Drag-to-reorder math (`reorder.ts`): the key a moved row gets between its new neighbours.
//!
//! The trap (TV-U1): a column's list holds every task in it, hidden finished ones included, so a
//! new key can never equal a hidden task's (the same `position` orders the List).

use crate::order::positions::{between_positions, Positioned};

/// The key for the row at `to_index` of `ordered`, the list in its target order with the moved row
/// already there (`positionForReorder`).
pub fn position_for_reorder(ordered: &[&str], to_index: usize) -> String {
    let before = if to_index > 0 {
        ordered.get(to_index - 1).copied()
    } else {
        None
    };
    let after = ordered.get(to_index + 1).copied();
    between_positions(before, after)
}

/// A copy of `list` with the item at `from` moved to `to`, both clamped (`moveItem`).
pub fn move_item<T: Clone>(list: &[T], from: usize, to: usize) -> Vec<T> {
    let mut next = list.to_vec();
    if next.is_empty() {
        return next;
    }
    let last = next.len() - 1;
    let moved = next.remove(from.min(last));
    next.insert(to.min(last), moved);
    next
}

/// Where a board card lands (`boardDropPosition`): `active_id` dropped on `over_id`, or at the end
/// of `dest` when None. `source` and `dest` are the same slice for a reorder within a column (the
/// TypeScript identity check is a pointer check here). None: no move.
pub fn board_drop_position<P: Positioned>(
    active_id: &str,
    over_id: Option<&str>,
    source: &[P],
    dest: &[P],
) -> Option<String> {
    if std::ptr::eq(source, dest) {
        let over_id = over_id?;
        let from = source.iter().position(|t| t.id() == active_id)?;
        let to = source.iter().position(|t| t.id() == over_id)?;
        if from == to {
            return None;
        }
        let keys: Vec<&str> = source.iter().map(Positioned::position).collect();
        return Some(position_for_reorder(&move_item(&keys, from, to), to));
    }
    let moving = source.iter().find(|t| t.id() == active_id)?;
    let over = over_id.and_then(|o| dest.iter().position(|t| t.id() == o));
    let at = over.unwrap_or(dest.len());
    let mut keys: Vec<&str> = dest.iter().map(Positioned::position).collect();
    keys.insert(at, moving.position());
    Some(position_for_reorder(&keys, at))
}
