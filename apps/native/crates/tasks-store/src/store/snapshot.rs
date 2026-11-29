//! What every reader gets (\`store.ts\` \`StoreSnapshot\`, :157-215, and \`buildSnapshot\`): an
//! immutable \`Arc<Snapshot>\`, swapped whole on every change and sent on a watch channel.
//!
//! The trap it exists for: a view redraws when a list's identity changes, so each list keeps its
//! \`Arc\` while its rows do (a task edit keeps both project lists; a project rename keeps both task
//! lists unless the archived set changed). Rows that don't read are dropped, never shown half.

use std::collections::HashMap;
use std::rc::Rc;
use std::sync::Arc;

use jiff::tz::TimeZone;
use moduo_contracts::model::{
    AgentSession, Area, Bucket, ProjectStatus, Section, Tag, TagLink, Task, TaskCompletion,
    TaskQueueEntry, TaskRelation, TaskReminder, TaskSession, TaskWaitingEntry, Team, TeamMember,
};
use moduo_contracts::task_rows as rows;
use moduo_sync_kernel::collection::Truncation;
use serde_json::Value;

use super::Row;
use crate::reads::sort_queue_entries;

/// One person's Tasks in one workspace, as shown. Shared until the next change: never mutated.
#[derive(Clone, Debug, Default)]
pub struct Snapshot {
    pub workspace_id: String,
    pub user_id: String,
    /// The first answer is in (the device copy or the server). Before it, views show a skeleton.
    pub loaded: bool,
    /// A first load failed with nothing on the device to show.
    pub error: Option<String>,
    /// A later read failed (not the network): what's shown may be out of date.
    pub sync_error: Option<String>,
    /// Showing the device copy; the server hasn't answered yet this session.
    pub from_cache: bool,
    /// Done, Won't do and Backlog tasks have been read too.
    pub rest_loaded: bool,
    pub offline: bool,
    /// Writes waiting to be sent (the outbox is NT-8: always 0 here).
    pub pending: usize,
    /// Every read cut at its ceiling: non-empty must be shown.
    pub truncated: Vec<Truncation>,
    /// Live projects and their tasks; archived ones ride apart (TV-U6).
    pub tasks: Arc<Vec<Task>>,
    pub buckets: Arc<Vec<Bucket>>,
    pub archived_tasks: Arc<Vec<Task>>,
    pub archived_buckets: Arc<Vec<Bucket>>,
    pub tags: Arc<Vec<Tag>>,
    pub tag_links: Arc<Vec<TagLink>>,
    pub relations: Arc<Vec<TaskRelation>>,
    pub statuses: Arc<Vec<ProjectStatus>>,
    pub areas: Arc<Vec<Area>>,
    pub sections: Arc<Vec<Section>>,
    pub teams: Arc<Vec<Team>>,
    pub team_members: Arc<Vec<TeamMember>>,
    /// Every queue row I can see, in line-up order.
    pub queue: Arc<Vec<TaskQueueEntry>>,
    pub completions: Arc<Vec<TaskCompletion>>,
    pub sessions: Arc<Vec<TaskSession>>,
    pub reminders: Arc<Vec<TaskReminder>>,
    pub waiting: Arc<Vec<TaskWaitingEntry>>,
    pub agent_sessions: Arc<Vec<AgentSession>>,
    /// Saved views, as the server sent them (their model comes with the views block).
    pub views: Arc<Vec<Value>>,
    /// Live comments per task.
    pub comment_counts: Arc<HashMap<String, usize>>,
    /// Finished files per task.
    pub attachment_counts: Arc<HashMap<String, usize>>,
}

/// One table's rows as one typed list, kept while the collection's view is the same \`Rc\`, and
/// while the mapped rows are equal.
pub(super) struct Slot<T> {
    src: Option<Rc<Vec<Row>>>,
    out: Arc<Vec<T>>,
}

impl<T> Default for Slot<T> {
    fn default() -> Self {
        Self {
            src: None,
            out: Arc::new(Vec::new()),
        }
    }
}

/// \`next\` as an \`Arc\`, or \`old\` when it holds the same rows.
fn reuse<T: PartialEq>(old: &Arc<Vec<T>>, next: Vec<T>) -> Arc<Vec<T>> {
    if **old == next {
        old.clone()
    } else {
        Arc::new(next)
    }
}

impl<T: PartialEq> Slot<T> {
    fn get(&mut self, view: Rc<Vec<Row>>, map: impl Fn(&[Row]) -> Vec<T>) -> Arc<Vec<T>> {
        if self.src.as_ref().is_some_and(|s| Rc::ptr_eq(s, &view)) {
            return self.out.clone();
        }
        self.out = reuse(&self.out, map(&view));
        self.src = Some(view);
        self.out.clone()
    }
}

fn each<T>(rows: &[Row], f: impl Fn(&Value) -> Result<T, rows::RowError>) -> Vec<T> {
    rows.iter().filter_map(|r| f(&r.0).ok()).collect()
}

/// The typed lists, each kept while its table didn't change.
#[derive(Default)]
pub(super) struct Lists {
    tasks: Slot<Task>,
    buckets: Slot<Bucket>,
    split: Option<Split>,
    tags: Slot<Tag>,
    tag_links: Slot<TagLink>,
    relations: Slot<TaskRelation>,
    statuses: Slot<ProjectStatus>,
    areas: Slot<Area>,
    sections: Slot<Section>,
    teams: Slot<Team>,
    team_members: Slot<TeamMember>,
    queue: Slot<TaskQueueEntry>,
    completions: Slot<TaskCompletion>,
    sessions: Slot<TaskSession>,
    reminders: Slot<TaskReminder>,
    waiting: Slot<TaskWaitingEntry>,
    agent_sessions: Slot<AgentSession>,
    views: Slot<Value>,
    comments: Slot<(String, bool)>,
    comment_counts: Arc<HashMap<String, usize>>,
    attachments: Slot<(String, bool)>,
    attachment_counts: Arc<HashMap<String, usize>>,
}

/// The archived split of one (tasks, buckets) pair.
struct Split {
    tasks: Arc<Vec<Task>>,
    buckets: Arc<Vec<Bucket>>,
    live_tasks: Arc<Vec<Task>>,
    live_buckets: Arc<Vec<Bucket>>,
    archived_tasks: Arc<Vec<Task>>,
    archived_buckets: Arc<Vec<Bucket>>,
}

/// Each table's shown rows, by the name the snapshot needs.
pub(super) struct Views {
    pub tasks: Rc<Vec<Row>>,
    pub buckets: Rc<Vec<Row>>,
    pub tags: Rc<Vec<Row>>,
    pub tag_links: Rc<Vec<Row>>,
    pub relations: Rc<Vec<Row>>,
    pub statuses: Rc<Vec<Row>>,
    pub areas: Rc<Vec<Row>>,
    pub sections: Rc<Vec<Row>>,
    pub teams: Rc<Vec<Row>>,
    pub team_members: Rc<Vec<Row>>,
    pub queue: Rc<Vec<Row>>,
    pub completions: Rc<Vec<Row>>,
    pub comments: Rc<Vec<Row>>,
    pub sessions: Rc<Vec<Row>>,
    pub reminders: Rc<Vec<Row>>,
    pub waiting: Rc<Vec<Row>>,
    pub views: Rc<Vec<Row>>,
    pub agent_sessions: Rc<Vec<Row>>,
    pub attachments: Rc<Vec<Row>>,
}

fn counts(marks: &[(String, bool)]) -> HashMap<String, usize> {
    let mut out = HashMap::new();
    for (task, live) in marks {
        if *live {
            *out.entry(task.clone()).or_insert(0) += 1;
        }
    }
    out
}

impl Lists {
    fn split(&mut self, tasks: Arc<Vec<Task>>, buckets: Arc<Vec<Bucket>>) -> &Split {
        let same = self
            .split
            .as_ref()
            .is_some_and(|s| Arc::ptr_eq(&s.tasks, &tasks) && Arc::ptr_eq(&s.buckets, &buckets));
        if !same {
            let archived: std::collections::HashSet<&str> = buckets
                .iter()
                .filter(|b| b.archived_at.is_some() && !b.is_system)
                .map(|b| b.id.as_str())
                .collect();
            let (mut lb, mut ab) = (Vec::new(), Vec::new());
            for b in buckets.iter() {
                if archived.contains(b.id.as_str()) {
                    ab.push(b.clone())
                } else {
                    lb.push(b.clone())
                }
            }
            let (mut lt, mut at) = (Vec::new(), Vec::new());
            for t in tasks.iter() {
                if archived.contains(t.bucket_id.as_str()) {
                    at.push(t.clone())
                } else {
                    lt.push(t.clone())
                }
            }
            let empty = Split {
                tasks: Arc::default(),
                buckets: Arc::default(),
                live_tasks: Arc::default(),
                live_buckets: Arc::default(),
                archived_tasks: Arc::default(),
                archived_buckets: Arc::default(),
            };
            let prev = self.split.take().unwrap_or(empty);
            self.split = Some(Split {
                live_tasks: reuse(&prev.live_tasks, lt),
                live_buckets: reuse(&prev.live_buckets, lb),
                archived_tasks: reuse(&prev.archived_tasks, at),
                archived_buckets: reuse(&prev.archived_buckets, ab),
                tasks,
                buckets,
            });
        }
        self.split.as_ref().expect("split was just set")
    }

    /// The lists for these views (the flags are the caller's).
    pub(super) fn build(&mut self, v: Views, tz: &TimeZone, base: Snapshot) -> Snapshot {
        let tasks = self
            .tasks
            .get(v.tasks, |r| each(r, |x| rows::task_row_to_model(x, tz)));
        let buckets = self
            .buckets
            .get(v.buckets, |r| each(r, rows::bucket_row_to_model));
        let split = self.split(tasks, buckets);
        let (lt, lb, at, ab) = (
            split.live_tasks.clone(),
            split.live_buckets.clone(),
            split.archived_tasks.clone(),
            split.archived_buckets.clone(),
        );
        let comments = self.comments.get(v.comments, |r| {
            each(r, rows::comment_mark_row_to_model)
                .into_iter()
                .map(|c| (c.task_id, c.deleted_at.is_none()))
                .collect()
        });
        let comment_counts = reuse_map(&self.comment_counts, counts(&comments));
        self.comment_counts = comment_counts.clone();
        let files = self.attachments.get(v.attachments, |r| {
            each(r, rows::attachment_mark_row_to_model)
                .into_iter()
                .filter(|f| f.status == "ready")
                .map(|f| (f.task_id, f.deleted_at.is_none()))
                .collect()
        });
        let attachment_counts = reuse_map(&self.attachment_counts, counts(&files));
        self.attachment_counts = attachment_counts.clone();
        Snapshot {
            tasks: lt,
            buckets: lb,
            archived_tasks: at,
            archived_buckets: ab,
            tags: self.tags.get(v.tags, |r| each(r, rows::tag_row_to_model)),
            tag_links: self
                .tag_links
                .get(v.tag_links, |r| each(r, rows::tag_link_row_to_model)),
            relations: self
                .relations
                .get(v.relations, |r| each(r, rows::task_relation_row_to_model)),
            statuses: self
                .statuses
                .get(v.statuses, |r| each(r, rows::project_status_row_to_model)),
            areas: self
                .areas
                .get(v.areas, |r| each(r, rows::area_row_to_model)),
            sections: self
                .sections
                .get(v.sections, |r| each(r, rows::section_row_to_model)),
            teams: self
                .teams
                .get(v.teams, |r| each(r, rows::team_row_to_model)),
            team_members: self
                .team_members
                .get(v.team_members, |r| each(r, rows::team_member_row_to_model)),
            queue: self.queue.get(v.queue, |r| {
                sort_queue_entries(each(r, rows::task_queue_row_to_model))
            }),
            completions: self.completions.get(v.completions, |r| {
                each(r, rows::task_completion_row_to_model)
            }),
            sessions: self
                .sessions
                .get(v.sessions, |r| each(r, rows::task_session_row_to_model)),
            reminders: self
                .reminders
                .get(v.reminders, |r| each(r, rows::task_reminder_row_to_model)),
            waiting: self
                .waiting
                .get(v.waiting, |r| each(r, rows::task_waiting_row_to_model)),
            agent_sessions: self.agent_sessions.get(v.agent_sessions, |r| {
                each(r, rows::agent_session_row_to_model)
            }),
            views: self
                .views
                .get(v.views, |r| r.iter().map(|x| x.0.clone()).collect()),
            comment_counts,
            attachment_counts,
            ..base
        }
    }
}

fn reuse_map(
    old: &Arc<HashMap<String, usize>>,
    next: HashMap<String, usize>,
) -> Arc<HashMap<String, usize>> {
    if **old == next {
        old.clone()
    } else {
        Arc::new(next)
    }
}
