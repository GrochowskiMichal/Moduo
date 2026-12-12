//! The one entry that opens a task or a project by id or handle (`moduo:entity:open`,
//! `use-task-deep-link.ts`, NT-55): search results and in-app links call [`Opener::open`]. The full
//! page itself (⏎, ↗, ⤡) is the views' own (`moduo_tasks_ui::full_page`).
//!
//! The traps this file exists for:
//!   - **While a link waits nothing else moves the place**: `TasksUi::hold_default` is
//!     `!link_settled(..)`, set after every change of the link (`sync_hold`).
//!   - **Reveal**: the place snaps to the task's project when the view open doesn't show it, its
//!     group unfolds (`ListState::reveal`), and the cursor moves to the row.
//!   - **A failed handle lookup is not "gone"**: it is asked again in 30 s (`HANDLE_RETRY_MS`)
//!     until the cursor moves; only a followed link says "Deleted task" or "Private item".

use moduo_contracts::model::Task as TaskRow;
use moduo_tasks_commands::handle_with_current_key;
use moduo_tasks_core::deep_link::{
    link_settled, reduce, DeepLinkCommand, DeepLinkEvent, DeepLinkPhase, DeepLinkState,
    DeepLinkStep, DeepLinkWorld, OpenTarget,
};
use moduo_tasks_core::search::{handle_link_step, normalize_handle, resolve_tasks_deep_link};
use moduo_tasks_ui::ui::inputs_of;
use moduo_tasks_ui::TasksUi;

use crate::workspaces::TaskKey;

/// What `OpenEntity` names.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EntityKind {
    Task,
    Project,
}

/// Open a task or a project by id or handle.
#[derive(Clone, Debug, PartialEq)]
pub struct OpenEntity {
    pub kind: EntityKind,
    pub target: OpenTarget,
}

impl OpenEntity {
    pub fn task(id: impl Into<String>) -> Self {
        Self {
            kind: EntityKind::Task,
            target: OpenTarget::Id(id.into()),
        }
    }

    pub fn handle(handle: impl Into<String>) -> Self {
        Self {
            kind: EntityKind::Task,
            target: OpenTarget::Handle(handle.into()),
        }
    }

    pub fn project(id: impl Into<String>) -> Self {
        Self {
            kind: EntityKind::Project,
            target: OpenTarget::Id(id.into()),
        }
    }
}

/// A followed link that opens nothing says why (`TaskGonePanel`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum LinkNotice {
    /// In Recently deleted: "Deleted task".
    Gone(String),
    /// Nothing you can open: "Private item".
    Private(String),
}

impl LinkNotice {
    pub fn words(&self) -> &'static str {
        match self {
            Self::Gone(_) => "Deleted task",
            Self::Private(_) => "Private item",
        }
    }
}

/// What a link asks of the server, answered later (`Opener::handle_answer`, `Opener::deleted`,
/// `Opener::retry`). The app's runs on the stores' thread; tests record the asks.
pub trait LinkAsk {
    /// The task a handle names.
    fn lookup(&mut self, handle: String);
    /// Whether the id is in Recently deleted.
    fn deleted(&mut self, id: String);
    /// Ask a failed lookup again in `HANDLE_RETRY_MS`.
    fn retry_later(&mut self);
    /// Whether the server can be asked at all.
    fn can_lookup(&self) -> bool;
}

/// One workspace's link state.
#[derive(Default)]
pub struct Opener {
    pub link: DeepLinkState,
    pub notice: Option<LinkNotice>,
}

impl Opener {
    /// Nothing inbound waits.
    pub fn settled(&self) -> bool {
        link_settled(&self.link)
    }

    fn sync_hold(&self, t: &mut TasksUi) {
        let hold = !self.settled();
        if t.inputs.hold_default != hold {
            t.hold_default(hold);
        }
    }

    /// The entry: the link is followed ("take me there"), then answered from what's loaded.
    pub fn open(
        &mut self,
        t: &mut TasksUi,
        open: OpenEntity,
        key: Option<&TaskKey>,
        ask: &mut dyn LinkAsk,
    ) {
        t.page.close();
        self.notice = None;
        self.link = reduce(&self.link, DeepLinkEvent::open(&open.target)).state;
        self.sync_hold(t);
        self.evaluate(t, key, ask);
    }

    /// On every snapshot: a waiting link may now be answered.
    pub fn evaluate(&mut self, t: &mut TasksUi, key: Option<&TaskKey>, ask: &mut dyn LinkAsk) {
        if !matches!(self.link.phase, DeepLinkPhase::AwaitingLoad { .. }) {
            return;
        }
        let step = world_step(&self.link, t, key, ask.can_lookup());
        self.run(t, step, key, ask);
    }

    /// A handle's answer from the server.
    pub fn handle_answer(
        &mut self,
        t: &mut TasksUi,
        handle: &str,
        answer: Result<Option<String>, ()>,
        key: Option<&TaskKey>,
        ask: &mut dyn LinkAsk,
    ) {
        let step = match answer {
            Ok(task_id) => reduce(
                &self.link,
                DeepLinkEvent::HandleResolved {
                    handle,
                    task_id: task_id.as_deref(),
                },
            ),
            Err(()) => {
                let cursor = t.cursor().map(str::to_string);
                let now = jiff::Timestamp::now().as_millisecond();
                ask.retry_later();
                reduce(
                    &self.link,
                    DeepLinkEvent::HandleFailed {
                        handle,
                        now,
                        cursor: cursor.as_deref(),
                    },
                )
            }
        };
        self.run(t, step, key, ask);
    }

    /// The retry's time came: ask again.
    pub fn retry(&mut self, t: &mut TasksUi, key: Option<&TaskKey>, ask: &mut dyn LinkAsk) {
        let step = reduce(&self.link, DeepLinkEvent::Retry);
        self.run(t, step, key, ask);
        self.evaluate(t, key, ask);
    }

    /// Recently deleted holds the id: "Deleted task" in place of "Private item".
    pub fn deleted(&mut self, id: &str) {
        if self.notice == Some(LinkNotice::Private(id.to_string())) {
            self.notice = Some(LinkNotice::Gone(id.to_string()));
        }
    }

    /// The cursor moved: a failed handle link lets go once you pick another task.
    pub fn cursor_moved(&mut self, t: &mut TasksUi, id: Option<&str>) {
        self.link = reduce(&self.link, DeepLinkEvent::CursorMoved { id }).state;
        self.sync_hold(t);
    }

    fn run(
        &mut self,
        t: &mut TasksUi,
        step: DeepLinkStep,
        key: Option<&TaskKey>,
        ask: &mut dyn LinkAsk,
    ) {
        self.link = step.state;
        self.sync_hold(t);
        for c in step.commands {
            self.command(t, c, key, ask);
        }
    }

    fn command(
        &mut self,
        t: &mut TasksUi,
        c: DeepLinkCommand,
        key: Option<&TaskKey>,
        ask: &mut dyn LinkAsk,
    ) {
        match c {
            DeepLinkCommand::OpenTask {
                task_id, snap_to, ..
            } => {
                if let Some(place) = snap_to {
                    t.pick(&place);
                }
                t.list.reveal(&task_id, &t.ctx);
                t.select(Some(task_id));
                t.flush();
            }
            DeepLinkCommand::OpenPlace { place } => {
                t.pick(&place);
                t.flush();
            }
            DeepLinkCommand::Gone { id, external } => {
                if external {
                    self.say_gone(id, ask);
                }
            }
            DeepLinkCommand::Lookup { handle } => ask.lookup(handle),
            DeepLinkCommand::Follow {
                task_id, external, ..
            } => match task_id {
                Some(id) => {
                    self.link = reduce(
                        &self.link,
                        DeepLinkEvent::UrlChanged {
                            id: Some(&id),
                            intent: external,
                        },
                    )
                    .state;
                    self.sync_hold(t);
                    self.evaluate(t, key, ask);
                }
                None => {
                    let handle = self.link.url.clone().unwrap_or_default();
                    let step = reduce(
                        &self.link,
                        DeepLinkEvent::UrlChanged {
                            id: None,
                            intent: false,
                        },
                    );
                    self.link = step.state;
                    self.sync_hold(t);
                    if external {
                        self.say_gone(handle, ask);
                    }
                }
            },
        }
    }

    /// "Private item" at once; "Deleted task" once Recently deleted says so.
    fn say_gone(&mut self, id: String, ask: &mut dyn LinkAsk) {
        self.notice = Some(LinkNotice::Private(id.clone()));
        ask.deleted(id);
    }
}

fn world_step(
    link: &DeepLinkState,
    t: &TasksUi,
    key: Option<&TaskKey>,
    can_lookup: bool,
) -> DeepLinkStep {
    let snap = &t.ctx.snapshot;
    let inputs = inputs_of(snap);
    let all: Vec<std::sync::Arc<TaskRow>> = snap
        .tasks
        .iter()
        .chain(snap.archived_tasks.iter())
        .cloned()
        .collect();
    let mut buckets = inputs.bucket_ids.clone();
    buckets.extend(inputs.archived_bucket_ids.iter().cloned());
    let rest = snap.rest_loaded;
    // "mod 142" and an earlier key ("OLD-142") read as the current handle; a loaded task answers.
    let current = key.and_then(|k| k.key.as_deref());
    let handle_step = |id: &str| {
        let typed = normalize_handle(id)?;
        let aliases = key.map_or(&[][..], |k| k.aliases.as_slice());
        let handle = handle_with_current_key(&typed, current, aliases);
        Some(handle_link_step(&handle, &all, current, rest))
    };
    let target = |id: &str| resolve_tasks_deep_link(id, &all, &buckets, inputs.inbox_id.as_deref());
    // The place's tasks, folded groups among them: a folded row unfolds in place (`scopeTasksAll`).
    let in_scope = |id: &str| t.list.holds(id);
    let world = DeepLinkWorld {
        ready: snap.loaded,
        rest_loaded: rest,
        handle_step: &handle_step,
        target: &target,
        in_scope: &in_scope,
        can_lookup,
    };
    reduce(link, DeepLinkEvent::Evaluate(world))
}
