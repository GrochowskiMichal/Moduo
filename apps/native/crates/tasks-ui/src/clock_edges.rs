//! Which minutes can change a fact (step 5a): the clock is a tracked input, so a minute that moves
//! no fact syncs nothing.
//!
//! Every surface works out its facts from `ctx.clock`. A new day, zone or hour cycle syncs them
//! all (`TasksUi::set_clock`). Within a day a fact reads the instant only by comparing it with an
//! instant of the data, and these are all of them:
//!   - drift (`is_drifted`): a task's `scheduled_at` (the List's and Board's rows, the rail's
//!     counts, the drift triage, the Scheduled filter);
//!   - a missed session (`is_missed_session`, Upcoming's words): `scheduled_at` plus its length;
//!   - Completed → Last 7 days (the List): a done task's `completed_at`, else `updated_at`, plus
//!     a week;
//!   - the Timeline's shown session (`shown_session_start`): a session's end (its start too);
//!   - Recently deleted (`trash_entries`): an entry's `deleted_at` plus the trash's 30 days.
//!
//! A tick that crosses none of those instants leaves every fact as it was: only the views that
//! read the clock themselves (the timer, ages, "missed") draw again. A fact that starts reading
//! the instant some other way adds its instants here, or a minute leaves it stale.

use std::sync::{Arc, Weak};

use jiff::Timestamp;
use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_core::trash::TasksTrash;
use moduo_tasks_core::TRASH_DAYS;
use moduo_tasks_store::store::Snapshot;

const DAY_S: i64 = 86_400;

/// The instants (whole seconds) a minute may cross, read once per snapshot.
#[derive(Default)]
pub(crate) struct ClockEdges {
    /// The snapshot they were read from (a `Weak`, so its address is never reused meanwhile).
    of: Weak<Snapshot>,
    /// Drift, missed sessions and sessions, sorted.
    tasks: Vec<i64>,
    /// Done tasks leaving Last 7 days, sorted.
    done: Vec<i64>,
}

fn secs(iso: Option<&str>) -> Option<i64> {
    iso.and_then(|s| s.parse::<Timestamp>().ok())
        .map(|t| t.as_second())
}

/// Whether a sorted list holds an instant in `lo..=hi`.
fn hits(sorted: &[i64], lo: i64, hi: i64) -> bool {
    let i = sorted.partition_point(|&e| e < lo);
    sorted.get(i).is_some_and(|&e| e <= hi)
}

impl ClockEdges {
    fn read(&mut self, snap: &Arc<Snapshot>) {
        let (mut tasks, mut done) = (Vec::new(), Vec::new());
        for t in snap.tasks.iter().chain(snap.archived_tasks.iter()) {
            if let Some(at) = secs(t.scheduled_at.as_deref()) {
                tasks.push(at);
                tasks.push(at + t.duration_minutes.unwrap_or(0).max(0) * 60);
            }
            if t.status == TaskStatus::Done {
                // As the List reads it: `completed_at`, else `updated_at`.
                let at = t.completed_at.as_deref().or(Some(t.updated_at.as_str()));
                if let Some(at) = secs(at) {
                    done.push(at + 7 * DAY_S);
                }
            }
        }
        for s in snap.sessions.iter() {
            tasks.extend(secs(Some(&s.starts_at)));
            tasks.extend(secs(Some(&s.ends_at)));
        }
        tasks.sort_unstable();
        done.sort_unstable();
        *self = Self {
            of: Arc::downgrade(snap),
            tasks,
            done,
        };
    }

    /// Whether moving the clock between `from` and `to` (either way) may change a fact read from
    /// `snap`, the trash and the List's Completed choice (`week`: Last 7 days).
    pub(crate) fn crossed(
        &mut self,
        snap: &Arc<Snapshot>,
        trash: Option<&TasksTrash>,
        week: bool,
        from: Timestamp,
        to: Timestamp,
    ) -> bool {
        if !std::ptr::eq(self.of.as_ptr(), Arc::as_ptr(snap)) {
            self.read(snap);
        }
        // Whole seconds, both ends in: an instant inside the second either end is in counts.
        let (lo, hi) = (
            from.as_second().min(to.as_second()),
            from.as_second().max(to.as_second()),
        );
        let trashed = trash.is_some_and(|t| {
            let deleted = t.tasks.iter().map(|x| &x.deleted_at);
            deleted
                .chain(t.buckets.iter().map(|x| &x.deleted_at))
                .filter_map(|d| secs(d.as_deref()))
                .any(|at| (lo..=hi).contains(&(at + TRASH_DAYS * DAY_S)))
        });
        hits(&self.tasks, lo, hi) || (week && hits(&self.done, lo, hi)) || trashed
    }
}

#[cfg(test)]
mod tests {
    use super::hits;

    #[test]
    fn an_instant_counts_inside_either_end() {
        let v = [10, 20, 30];
        assert!(hits(&v, 20, 20));
        assert!(hits(&v, 15, 25));
        assert!(hits(&v, 30, 40));
        assert!(!hits(&v, 21, 29));
        assert!(!hits(&v, 31, 99));
        assert!(!hits(&[], 0, 99));
    }
}
