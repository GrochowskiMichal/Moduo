//! What one snapshot changed after the one before it (native perf plan, step 4): the task ids,
//! and whether anything else moved. A model caught up per id reads this; `None` means it can't
//! follow (a first snapshot, a gap, a whole read) and must work everything out again.
//!
//! The trap: the journal (`Snapshot::changes`) names the task ids, but the other tables are
//! compared by identity here, so nothing outside the tasks can move unseen.

use std::collections::HashSet;
use std::sync::Arc;

use moduo_tasks_store::reads::SyncTable;
use moduo_tasks_store::store::{Changes, Snapshot};

/// One build's changes, as a model kept per task reads them.
#[derive(Debug)]
pub struct Step {
    /// The task ids changed (live or archived projects', new, changed or gone).
    pub tasks: HashSet<String>,
    /// Only the tasks moved: every other table and flag is the very same.
    pub tasks_only: bool,
}

/// The step from `prev` to `next`, when `next` names every task id changed since `prev`.
///
/// A snapshot counts its changes from the last one its store published (`changes.base`), all of
/// them since, and carries what that published one had changed before it (`changes.before`). So
/// it covers `prev` when both come from the same store and `prev` was built at or after one of
/// those bases (a reader that kept up, or missed one publish): the ids named are then a superset of
/// `prev`'s to `next`, and reading an unchanged task again only finds it the same.
pub fn step(prev: &Snapshot, next: &Snapshot) -> Option<Step> {
    let ch = &next.changes;
    if prev.store == 0
        || prev.store != next.store
        || prev.rev >= next.rev
        || prev.workspace_id != next.workspace_id
    {
        return None;
    }
    let follows = |c: &Changes| !c.full && !c.rebuild(SyncTable::Tasks);
    let ids = |c: &Changes| {
        c.table(SyncTable::Tasks)
            .into_iter()
            .flat_map(|t| t.upserted.iter().chain(t.removed.iter()))
            .cloned()
            .collect::<Vec<String>>()
    };
    let mut tasks: HashSet<String> = HashSet::new();
    if !follows(ch) {
        return None;
    }
    if ch.base > prev.rev {
        // One publish missed: the published snapshot's own changes cover the gap.
        let before = ch
            .before
            .as_deref()
            .filter(|b| follows(b) && b.base <= prev.rev && prev.rev < ch.base)?;
        tasks.extend(ids(before));
    }
    tasks.extend(ids(ch));
    Some(Step {
        tasks_only: others_same(prev, next),
        tasks,
    })
}

/// Everything but the tasks is the very same (by identity, never by value).
pub fn others_same(a: &Snapshot, b: &Snapshot) -> bool {
    fn same<T: ?Sized>(x: &Arc<T>, y: &Arc<T>) -> bool {
        Arc::ptr_eq(x, y)
    }
    a.user_id == b.user_id
        && a.loaded == b.loaded
        && a.from_cache == b.from_cache
        && a.rest_loaded == b.rest_loaded
        && a.offline == b.offline
        && same(&a.buckets, &b.buckets)
        && same(&a.archived_buckets, &b.archived_buckets)
        && a.tags.ptr_eq(&b.tags)
        && same(&a.tag_links, &b.tag_links)
        && same(&a.relations, &b.relations)
        && same(&a.statuses, &b.statuses)
        && same(&a.areas, &b.areas)
        && same(&a.sections, &b.sections)
        && same(&a.teams, &b.teams)
        && same(&a.team_members, &b.team_members)
        && same(&a.queue, &b.queue)
        && same(&a.completions, &b.completions)
        && same(&a.sessions, &b.sessions)
        && same(&a.reminders, &b.reminders)
        && same(&a.waiting, &b.waiting)
        && same(&a.agent_sessions, &b.agent_sessions)
        && same(&a.views, &b.views)
        && same(&a.comment_counts, &b.comment_counts)
        && same(&a.attachment_counts, &b.attachment_counts)
}
