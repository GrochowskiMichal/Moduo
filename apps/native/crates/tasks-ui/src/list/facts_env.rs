//! What a row's facts are read from beyond its task (`FactsInput`): the place's lookups, built once
//! per rebuild and shared by the whole rebuild and the per-change catch-up (`catch_up.rs`), so
//! both read a row's inputs the same way.

use std::collections::HashMap;
use std::rc::Rc;
use std::sync::Arc;

use moduo_contracts::model::{AgentSession, Task};
use moduo_tasks_core::derived::TasksData;
use moduo_tasks_store::store::Snapshot;

use super::{Kept, ListState};
use crate::facts::{row_facts, FactsInput};
use crate::ui::Ctx;
use crate::words::Clock;

/// The lookups every row's facts read.
pub(super) struct FactsEnv<'a> {
    s: &'a Snapshot,
    data: &'a TasksData,
    projects: HashMap<&'a str, &'a str>,
    sections: HashMap<&'a str, &'a str>,
    agents: HashMap<&'a str, Vec<&'a AgentSession>>,
    inbox_id: Option<String>,
    /// The project shows where the scope doesn't imply it (`showBucket`): across projects.
    /// Grouped by project, the header already says it (`showBucketPill`).
    spans: bool,
    me: Option<String>,
    people: &'a HashMap<String, String>,
    inbox_place: bool,
    upcoming: bool,
    pub(super) clock: &'a Clock,
}

impl<'a> FactsEnv<'a> {
    pub(super) fn new(
        l: &ListState,
        ctx: &'a Ctx,
        s: &'a Snapshot,
        data: &'a TasksData,
        clock: &'a Clock,
    ) -> Self {
        // The agent marks (NT-55), grouped by task once.
        let mut agents: HashMap<&str, Vec<&AgentSession>> = HashMap::new();
        for a in s.agent_sessions.iter() {
            agents.entry(a.task_id.as_str()).or_default().push(a);
        }
        Self {
            s,
            data,
            projects: data
                .all_buckets
                .iter()
                .map(|b| (b.id.as_str(), b.name.as_str()))
                .collect(),
            sections: s
                .sections
                .iter()
                .map(|x| (x.id.as_str(), x.name.as_str()))
                .collect(),
            agents,
            inbox_id: data.inbox.as_ref().as_ref().map(|b| b.id.clone()),
            spans: matches!(l.place.as_str(), "all" | "mine" | "upcoming" | "today")
                && l.effective_group_by() != moduo_tasks_core::GroupBy::Bucket,
            me: ctx.user().map(str::to_string),
            people: &ctx.people,
            inbox_place: l.place == "inbox",
            upcoming: l.place == "upcoming",
            clock,
        }
    }

    /// A row's inputs beyond its task.
    pub(super) fn input(&self, task: &Task) -> FactsInput {
        let (s, data, people) = (self.s, self.data, self.people);
        let section = task
            .section_id
            .clone()
            .flatten()
            .and_then(|id| self.sections.get(id.as_str()).map(|n| n.to_string()));
        let is_inbox = self.inbox_id.as_deref() == Some(task.bucket_id.as_str());
        FactsInput {
            task_key: None,
            project: if !self.spans {
                None
            } else if is_inbox {
                Some("Inbox".to_string())
            } else {
                self.projects
                    .get(task.bucket_id.as_str())
                    .map(|p| crate::words::project_label(p, section.as_deref()))
            },
            status_name: task
                .status_id
                .as_ref()
                .and_then(|id| data.status_by_id.get(id))
                .map(|st| st.name.clone()),
            progress: s
                .indexes
                .subtask_progress_of(&task.id, &s.tasks)
                .map(|p| (p.done, p.total)),
            comments: s.comment_counts.get(&task.id).copied().unwrap_or(0),
            attachments: s.attachment_counts.get(&task.id).copied().unwrap_or(0),
            blocked: s.indexes.is_blocked(&task.id, &s.tasks),
            agent: self.agents.get(task.id.as_str()).and_then(|v| {
                moduo_tasks_core::agent_mark::agent_row_mark(v, Some(task), |a| {
                    moduo_tasks_core::agent_mark::agent_who(a, Some(&s.user_id), |_| None)
                })
            }),
            tags: s.indexes.tag_names(&task.id, &s.tags),
            waiting: s.indexes.is_waiting(&task.id),
            queued: data.queued_task_ids.contains(&task.id),
            source: self
                .inbox_place
                .then(|| {
                    moduo_tasks_core::inbox::inbox_source_label(
                        task,
                        self.me.as_deref(),
                        &|id| people.get(id).and_then(|n| super::people::first_name(n)),
                        None,
                    )
                })
                .flatten(),
            assignee: task
                .assignee_id
                .as_ref()
                .map(|id| (id.clone(), people.get(id).cloned().unwrap_or_default())),
            inbox: is_inbox,
            when: self
                .upcoming
                .then(|| moduo_tasks_core::upcoming::upcoming_when(task, &self.clock.now))
                .flatten(),
        }
    }
}

/// How a place reads a row beyond the snapshot: whether the project shows, the Inbox's source
/// line, Upcoming's time.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub(super) struct Look {
    spans: bool,
    inbox_place: bool,
    upcoming: bool,
}

/// Rows' facts kept across places and snapshots (native perf plan, step 4): an entry holds while
/// its task is the very same row, the place reads it the same way (`Look`), and nothing else it
/// reads moved. The tables, the people and the clock: any change of them empties the cache. Other
/// tasks: a row's progress reads its children and its blocked mark its blockers, so a snapshot
/// that changed a task drops that task's, its parents' and its dependents' entries
/// (`FactsCache::follow`).
#[derive(Default)]
pub(super) struct FactsCache {
    /// Per way of reading (a place that shows projects and one that doesn't keep both).
    rows: HashMap<Look, HashMap<String, Kept>>,
    /// What the entries were read against.
    snap: Option<Arc<Snapshot>>,
    people: HashMap<String, String>,
    /// The clock's epoch (`Ctx::clock_epoch`): a quiet minute keeps every entry.
    clock: Option<u64>,
}

impl FactsCache {
    pub(super) fn clear(&mut self) {
        self.rows.clear();
        self.snap = None;
    }

    /// Catches up with `ctx`: drops what a new snapshot may have changed, or everything.
    pub(super) fn follow(&mut self, ctx: &Ctx) {
        let s = &*ctx.snapshot;
        if let Some(old) = &self.snap {
            if Arc::ptr_eq(old, s)
                && self.people == *ctx.people
                && self.clock == Some(*ctx.clock_epoch)
            {
                return;
            }
        }
        let step = self
            .snap
            .as_deref()
            .filter(|_| self.people == *ctx.people && self.clock == Some(*ctx.clock_epoch))
            .and_then(|old| {
                crate::step::step(old, s)
                    .filter(|st| st.tasks_only)
                    .map(|st| (old, st))
            });
        match step {
            Some((old, st)) => {
                let mut drop: Vec<String> = Vec::new();
                for c in &st.tasks {
                    drop.push(c.clone());
                    for snap in [old, s] {
                        let row = snap.tasks.get(c).or_else(|| snap.archived_tasks.get(c));
                        drop.extend(row.and_then(|t| t.parent_id.clone()));
                        drop.extend(
                            snap.indexes
                                .dependents_of(c, &snap.tasks)
                                .map(|t| t.id.clone()),
                        );
                    }
                }
                for rows in self.rows.values_mut() {
                    for id in &drop {
                        rows.remove(id);
                    }
                }
            }
            None => {
                self.rows.clear();
                self.people = (*ctx.people).clone();
                self.clock = Some(*ctx.clock_epoch);
            }
        }
        self.snap = Some(s.clone());
    }
}

impl FactsEnv<'_> {
    fn look(&self) -> Look {
        Look {
            spans: self.spans,
            inbox_place: self.inbox_place,
            upcoming: self.upcoming,
        }
    }
}

impl ListState {
    /// A row's kept facts: the cache's while they hold, the ones kept for it while its task and
    /// inputs hold, else worked out.
    pub(super) fn facts_for(
        &mut self,
        prev: Option<Kept>,
        task: &Arc<Task>,
        env: &FactsEnv,
    ) -> Kept {
        let look = env.look();
        if let Some(k) = self
            .facts_cache
            .rows
            .get(&look)
            .and_then(|rows| rows.get(&task.id))
        {
            if Arc::ptr_eq(&k.task, task) {
                return k.clone();
            }
        }
        let input = env.input(task);
        let facts = match prev {
            Some(k) if (Arc::ptr_eq(&k.task, task) || k.task == *task) && *k.input == input => {
                k.facts
            }
            _ => {
                self.facts_built += 1;
                Rc::new(row_facts(task, &input, env.clock))
            }
        };
        let kept = Kept {
            task: task.clone(),
            input: Rc::new(input),
            facts,
        };
        self.facts_cache
            .rows
            .entry(look)
            .or_default()
            .insert(task.id.clone(), kept.clone());
        kept
    }

    /// The facts cache caught up with `ctx` (before any row's facts are read).
    pub(super) fn follow_facts(&mut self, ctx: &Ctx) {
        self.facts_cache.follow(ctx);
    }
}
