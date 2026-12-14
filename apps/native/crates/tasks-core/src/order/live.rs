//! The live tasks in position order, caught up per changed id (native perf plan, step 4).
//!
//! `derived::live_tasks_of` filters a table's undeleted rows and sorts them by `position`
//! (bytewise), a stable sort: rows with the same position keep the table's order, which is each
//! row's `seq` (`table.rs`). So the list is ordered by `(position, seq)`, a total order, and a
//! changed row is taken out where its old key says and put back where its new key says, each by a
//! binary search: O(changes · log n) compares and one copy of the pointers.
//!
//! `live_tasks_of` stays the reference: `tests/it/derived_after.rs` runs random change sequences
//! through both.

use std::cmp::Ordering;
use std::collections::HashSet;
use std::sync::Arc;

use moduo_contracts::model::Task;

use crate::index::is_live;
use crate::table::Table;

/// Where a row sorts in its table's live list.
fn key_cmp(a: &Task, a_seq: u64, b: &Task, b_seq: u64) -> Ordering {
    a.position.cmp(&b.position).then(a_seq.cmp(&b_seq))
}

/// `prev` (the live list of `before`) caught up with `after`: every id in `changed` is taken out
/// as `before` held it and put back as `after` holds it. Ids `changed` doesn't name must be the
/// same rows, with the same `seq`, in both tables.
pub fn patch_live(
    prev: &[Arc<Task>],
    before: &Table<Task>,
    after: &Table<Task>,
    changed: &HashSet<String>,
) -> Vec<Arc<Task>> {
    let mut out = prev.to_vec();
    let seq_in = |t: &Table<Task>, id: &str| t.seq(id).unwrap_or(u64::MAX);
    for id in changed {
        let Some(old) = before.get(id).filter(|t| is_live(t)) else {
            continue;
        };
        let seq = seq_in(before, id);
        let at = out.partition_point(|x| key_cmp(x, seq_in(before, &x.id), old, seq).is_lt());
        match out.get(at) {
            Some(x) if x.id == *id => {
                out.remove(at);
            }
            // Not where its key says (a table out of step with its list): find it the long way.
            _ => {
                if let Some(i) = out.iter().position(|x| x.id == *id) {
                    out.remove(i);
                }
            }
        }
    }
    for id in changed {
        let Some(new) = after.get(id).filter(|t| is_live(t)) else {
            continue;
        };
        let seq = seq_in(after, id);
        let at = out.partition_point(|x| key_cmp(x, seq_in(after, &x.id), new, seq).is_lt());
        out.insert(at, new.clone());
    }
    out
}
