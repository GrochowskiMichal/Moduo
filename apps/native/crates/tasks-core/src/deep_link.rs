//! The task deep link (DF-1, MOD-28, NT-45) as one pure state machine, ported from
//! `apps/app/src/features/tasks/ui/plan/deep-link.ts`. The caller feeds it events and carries
//! out its commands. There is no address bar natively: the "url" is the id the open request (or
//! the plan's cursor mirror) last named. While a link waits (`AwaitingLoad`, `AwaitingHandle`,
//! `Failed`) nothing else may move the cursor or the place: `PlanInputs::hold_default` is
//! `!link_settled(..)`.
//!
//! ```text
//!   idle ──url_changed──▶ awaiting_load ──evaluate──▶ resolved (open, snap, gone)
//!                          │    ▲ retry
//!                          ▼    │
//!                   awaiting_handle ──handle_failed──▶ failed ──cursor_moved──▶ resolved
//!                          └──handle_resolved──▶ (follows to the task's id)
//! ```

use crate::folds::FoldChoices;
use crate::search::{HandleLinkStep, TasksDeepLinkTarget};

/// A handle link whose lookup failed is asked again this often, in ms (MOD-28).
pub const HANDLE_RETRY_MS: i64 = 30_000;

/// What `moduo:entity:open` asks for: a task or project id, or a handle (`MOD-142`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum OpenTarget {
    Id(String),
    Handle(String),
}

impl OpenTarget {
    /// The id the link carries (a handle is resolved by the machine).
    pub fn as_str(&self) -> &str {
        match self {
            Self::Id(s) | Self::Handle(s) => s,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum DeepLinkPhase {
    /// Nothing inbound: the link's id, if any, is the cursor's.
    Idle,
    /// An inbound link, waiting for the bundle (or for Done, Won't do and Backlog).
    AwaitingLoad { id: String, external: bool },
    /// A handle being found: here, else on the server.
    AwaitingHandle { handle: String, external: bool },
    /// The link was applied (or the id was the mirror's own).
    Resolved { id: String },
    /// The server couldn't answer for a handle: asked again at `retry_at` (or back online),
    /// until the cursor moves off `cursor`.
    Failed {
        handle: String,
        external: bool,
        retry_at: i64,
        cursor: Option<String>,
    },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DeepLinkState {
    pub phase: DeepLinkPhase,
    /// The id the link holds, as last seen.
    pub url: Option<String>,
    /// The id the mirror wrote last: arriving back, it's not a link.
    pub self_wrote: Option<String>,
}

impl Default for DeepLinkState {
    fn default() -> Self {
        Self {
            phase: DeepLinkPhase::Idle,
            url: None,
            self_wrote: None,
        }
    }
}

/// What a link can be answered from (`DeepLinkWorld`). Pure functions of the loaded bundle.
#[derive(Clone, Copy)]
pub struct DeepLinkWorld<'a> {
    /// The bundle loaded cleanly (a failed read's empty bundle can't answer).
    pub ready: bool,
    /// Done, Won't do and Backlog tasks are in too.
    pub rest_loaded: bool,
    /// A handle's next step; None when `id` isn't a handle.
    pub handle_step: &'a dyn Fn(&str) -> Option<HandleLinkStep>,
    /// A task or project id's target.
    pub target: &'a dyn Fn(&str) -> TasksDeepLinkTarget,
    /// The place open now already shows this task (no scope snap).
    pub in_scope: &'a dyn Fn(&str) -> bool,
    /// The server can be asked for a handle.
    pub can_lookup: bool,
}

#[derive(Clone, Copy)]
pub enum DeepLinkEvent<'a> {
    /// The link's id changed; `intent` is a "take me there" mark (entity-open).
    UrlChanged {
        id: Option<&'a str>,
        intent: bool,
    },
    /// The bundle changed: a waiting link may now be answered.
    Evaluate(DeepLinkWorld<'a>),
    HandleResolved {
        handle: &'a str,
        task_id: Option<&'a str>,
    },
    HandleFailed {
        handle: &'a str,
        now: i64,
        cursor: Option<&'a str>,
    },
    /// The failed handle's retry is due (the timer, or back online).
    Retry,
    CursorMoved {
        id: Option<&'a str>,
    },
    MirrorWritten {
        id: Option<&'a str>,
    },
}

impl<'a> DeepLinkEvent<'a> {
    /// The entry (React's `moduo:entity:open`): a link with the "take me there" mark.
    pub fn open(target: &'a OpenTarget) -> Self {
        Self::UrlChanged {
            id: Some(target.as_str()),
            intent: true,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum DeepLinkCommand {
    /// Select the task; snap the place to `snap_to` first when it isn't shown there.
    OpenTask {
        task_id: String,
        snap_to: Option<String>,
        external: bool,
    },
    /// A project link: open that place, leaving the pick to the backstop.
    OpenPlace { place: String },
    /// Nothing you can open: a followed link says so, a stale one clears quietly.
    Gone { id: String, external: bool },
    /// Ask the server which task a handle names.
    Lookup { handle: String },
    /// Replace the handle with its task's id (or clear it).
    Follow {
        handle: String,
        task_id: Option<String>,
        external: bool,
    },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DeepLinkStep {
    pub state: DeepLinkState,
    pub commands: Vec<DeepLinkCommand>,
}

fn none(state: DeepLinkState) -> DeepLinkStep {
    DeepLinkStep {
        state,
        commands: Vec::new(),
    }
}

/// Nothing inbound waits: the backstop, the mirror and the default place may act.
pub fn link_settled(state: &DeepLinkState) -> bool {
    matches!(
        state.phase,
        DeepLinkPhase::Idle | DeepLinkPhase::Resolved { .. }
    )
}

/// The machine's state for a render whose link may be newer than its last event.
pub fn deep_link_at(state: &DeepLinkState, url: Option<&str>) -> DeepLinkState {
    if state.url.as_deref() == url {
        state.clone()
    } else {
        reduce(
            state,
            DeepLinkEvent::UrlChanged {
                id: url,
                intent: false,
            },
        )
        .state
    }
}

/// `deepLinkReducer`.
pub fn reduce(state: &DeepLinkState, event: DeepLinkEvent<'_>) -> DeepLinkStep {
    let mut next = state.clone();
    match event {
        DeepLinkEvent::UrlChanged { id, intent } => {
            let Some(id) = id else {
                next.url = None;
                next.phase = DeepLinkPhase::Idle;
                return none(next);
            };
            next.url = Some(id.to_string());
            next.phase = if Some(id) == state.self_wrote.as_deref() {
                DeepLinkPhase::Resolved { id: id.into() }
            } else {
                DeepLinkPhase::AwaitingLoad {
                    id: id.into(),
                    external: intent,
                }
            };
            none(next)
        }
        DeepLinkEvent::Evaluate(world) => match &state.phase {
            DeepLinkPhase::AwaitingLoad { id, external } => evaluate(state, id, *external, &world),
            _ => none(next),
        },
        DeepLinkEvent::HandleResolved { handle: h, task_id } => match &state.phase {
            // A late answer for a link that has moved on is dropped.
            DeepLinkPhase::AwaitingHandle { handle, external } if handle == h => DeepLinkStep {
                commands: vec![DeepLinkCommand::Follow {
                    handle: handle.clone(),
                    task_id: task_id.map(Into::into),
                    external: *external,
                }],
                state: next,
            },
            _ => none(next),
        },
        DeepLinkEvent::HandleFailed {
            handle: h,
            now,
            cursor,
        } => {
            if let DeepLinkPhase::AwaitingHandle { handle, external } = &state.phase {
                if handle == h {
                    next.phase = DeepLinkPhase::Failed {
                        handle: handle.clone(),
                        external: *external,
                        retry_at: now + HANDLE_RETRY_MS,
                        cursor: cursor.map(Into::into),
                    };
                }
            }
            none(next)
        }
        DeepLinkEvent::Retry => {
            if let DeepLinkPhase::Failed {
                handle, external, ..
            } = &state.phase
            {
                next.phase = DeepLinkPhase::AwaitingLoad {
                    id: handle.clone(),
                    external: *external,
                };
            }
            none(next)
        }
        DeepLinkEvent::CursorMoved { id } => {
            // Picking a task while a failed handle waits lets the link go (MOD-28).
            if let DeepLinkPhase::Failed { handle, cursor, .. } = &state.phase {
                if id != cursor.as_deref() {
                    next.phase = DeepLinkPhase::Resolved { id: handle.clone() };
                }
            }
            none(next)
        }
        DeepLinkEvent::MirrorWritten { id } => {
            next.self_wrote = id.map(Into::into);
            none(next)
        }
    }
}

/// Answer a waiting link from the world (`evaluate`).
pub fn evaluate(
    state: &DeepLinkState,
    id: &str,
    external: bool,
    world: &DeepLinkWorld<'_>,
) -> DeepLinkStep {
    // A failed read leaves an empty bundle: resolving against it would strip a valid link.
    if !world.ready {
        return none(state.clone());
    }
    let step = (world.handle_step)(id);
    // Done, Won't do and Backlog arrive after the open ones: a link waits for them.
    let waits = match &step {
        Some(s) => matches!(s, HandleLinkStep::Wait),
        None => !world.rest_loaded && (world.target)(id) == TasksDeepLinkTarget::None,
    };
    if waits {
        return none(state.clone());
    }
    let mut next = state.clone();
    if let Some(step) = step {
        next.phase = DeepLinkPhase::AwaitingHandle {
            handle: id.into(),
            external,
        };
        let command = match step {
            HandleLinkStep::Task { task_id } => DeepLinkCommand::Follow {
                handle: id.into(),
                task_id: Some(task_id),
                external,
            },
            // Without a server, what's loaded is all there is.
            _ if !world.can_lookup => DeepLinkCommand::Follow {
                handle: id.into(),
                task_id: None,
                external,
            },
            _ => DeepLinkCommand::Lookup { handle: id.into() },
        };
        return DeepLinkStep {
            state: next,
            commands: vec![command],
        };
    }
    next.phase = DeepLinkPhase::Resolved { id: id.into() };
    let command = match (world.target)(id) {
        TasksDeepLinkTarget::None => DeepLinkCommand::Gone {
            id: id.into(),
            external,
        },
        TasksDeepLinkTarget::Bucket { scope } => DeepLinkCommand::OpenPlace { place: scope },
        TasksDeepLinkTarget::Task { task_id, scope } => DeepLinkCommand::OpenTask {
            snap_to: (!(world.in_scope)(&task_id)).then_some(scope),
            task_id,
            external,
        },
    };
    DeepLinkStep {
        state: next,
        commands: vec![command],
    }
}

/// A fold-all reset of a grouped List after a link opened a task: every group takes `folded`,
/// except the opened task's group, which stays open so the link can't be folded away.
pub fn fold_reset_keeping_open(
    group_ids: &[String],
    folded: bool,
    opened_group: Option<&str>,
) -> FoldChoices {
    group_ids
        .iter()
        .map(|g| (g.clone(), folded && Some(g.as_str()) != opened_group))
        .collect()
}
