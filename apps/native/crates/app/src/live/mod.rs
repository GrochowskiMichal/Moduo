//! Live in the bottom bar's centre (`features/live/live-model.ts`, `live-words.ts`,
//! `live-agents.ts`; specs/live-capsules.md LC-1, LC-2): one capsule per live thing, in one fixed
//! order, each saying the same words at rest, compact and to a screen reader. Nothing live leaves
//! the centre empty.
//!
//! Native has the data for three of the web's five: Offline (the Tasks store's sync state), Focus
//! (the task timer's run) and your agents (`agent_sessions`, which the Tasks store already reads).
//! The next meeting and Soundspace have no native engine yet, so they never show here.
//!
//! The traps this file exists for:
//!   - **Pure.** Nothing here reads an engine: the window turns what the store and the timer say
//!     into these inputs, and the view draws what [`live_capsules`] returns.
//!   - **Quiet sync.** Online, a change on its way out shows only once it has waited
//!     [`PENDING_QUIET`] (`waited_long`), so the bar doesn't flash after every check-off.
//!   - **No middle dot** in any of these words.

pub mod feed;
pub mod view;

use std::collections::HashSet;
use std::time::Duration;

use moduo_contracts::model::{AgentSession, AgentSessionLink, Task};
use moduo_contracts::vocab::AgentSessionState;

/// Online, changes that leave within this never show in the bar (`PENDING_QUIET_MS`).
pub const PENDING_QUIET: Duration = Duration::from_millis(5000);

/// The kinds, in the bar's fixed order (`LIVE_ORDER`; most urgent nearest the left).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum LiveKind {
    Offline,
    Meeting,
    Focus,
    Agents,
    Soundspace,
}

impl LiveKind {
    pub const ORDER: [LiveKind; 5] = [
        Self::Offline,
        Self::Meeting,
        Self::Focus,
        Self::Agents,
        Self::Soundspace,
    ];

    /// Its id in element keys (`live-offline`).
    pub fn id(self) -> &'static str {
        match self {
            Self::Offline => "offline",
            Self::Meeting => "meeting",
            Self::Focus => "focus",
            Self::Agents => "agents",
            Self::Soundspace => "soundspace",
        }
    }
}

/// The glyph a capsule leads with.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LiveIcon {
    CloudOff,
    Sync,
    Timer,
    Cup,
    Pause,
    Bot,
}

/// One capsule: what it says at rest, compact, and to a screen reader.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LiveCapsule {
    pub kind: LiveKind,
    pub icon: LiveIcon,
    /// The warning colour (sync trouble).
    pub warning: bool,
    /// Before the words, in tabular secondary text (Focus's clock).
    pub lead: Option<String>,
    /// The words; they truncate first on a narrow bar.
    pub label: String,
    /// The amber dot: an agent needs you.
    pub dot: bool,
    /// What compact form keeps besides the icon: a number or a clock.
    pub compact: Option<String>,
    /// The whole thing in words, for the button's accessible name.
    pub spoken: String,
}

impl LiveCapsule {
    fn new(kind: LiveKind, icon: LiveIcon, label: impl Into<String>) -> Self {
        Self {
            kind,
            icon,
            warning: false,
            lead: None,
            label: label.into(),
            dot: false,
            compact: None,
            spoken: String::new(),
        }
    }
}

/// A card's head: its title and one quiet meta line.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LiveCardHead {
    pub title: String,
    pub meta: String,
}

fn head(title: impl Into<String>, meta: impl Into<String>) -> LiveCardHead {
    LiveCardHead {
        title: title.into(),
        meta: meta.into(),
    }
}

// ── Offline ──

/// The Tasks store's sync state.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct OfflineInput {
    pub offline: bool,
    /// Captures and check-offs waiting on this device.
    pub pending: usize,
    /// A refresh that failed (a refused session, an ended trial).
    pub sync_error: Option<String>,
    /// Something has waited at least [`PENDING_QUIET`].
    pub waited_long: bool,
}

fn changes(n: usize) -> String {
    if n == 1 {
        "1 change".into()
    } else {
        format!("{n} changes")
    }
}

/// Offline while the network is gone (the warning colour); "Not up to date" when a refresh
/// failed; "2 waiting to sync" while changes that have waited a while go out. Nothing when all is
/// sent, or while they're on their way.
pub fn offline_capsule(input: &OfflineInput) -> Option<LiveCapsule> {
    let pending = input.pending;
    if !input.offline && input.sync_error.is_none() && (pending == 0 || !input.waited_long) {
        return None;
    }
    let count = (pending > 0).then(|| pending.to_string());
    let mut c = if input.offline {
        let mut c = LiveCapsule::new(LiveKind::Offline, LiveIcon::CloudOff, "Offline");
        c.warning = true;
        c.spoken = if pending > 0 {
            format!("Offline, {} waiting", changes(pending))
        } else {
            "Offline".into()
        };
        c
    } else if input.sync_error.is_some() {
        let mut c = LiveCapsule::new(LiveKind::Offline, LiveIcon::CloudOff, "Not up to date");
        c.warning = true;
        c.spoken = "Not up to date".into();
        c
    } else {
        let mut c = LiveCapsule::new(
            LiveKind::Offline,
            LiveIcon::Sync,
            format!("{pending} waiting to sync"),
        );
        c.spoken = format!("{} waiting to sync", changes(pending));
        c
    };
    c.compact = count;
    Some(c)
}

fn is_are(n: usize) -> &'static str {
    if n == 1 {
        "is"
    } else {
        "are"
    }
}

/// The Offline card's head.
pub fn offline_card(input: &OfflineInput) -> LiveCardHead {
    let n = input.pending;
    if input.offline {
        let meta = if n > 0 {
            format!(
                "{} {} saved on this device and send when you're back.",
                changes(n),
                is_are(n)
            )
        } else {
            "Your tasks show the copy on this device until you're back.".into()
        };
        return head("Offline", meta);
    }
    if let Some(why) = &input.sync_error {
        return head("Not up to date", format!("Tasks couldn't refresh ({why})."));
    }
    head(
        "Syncing",
        format!("{} {} on the way.", changes(n), is_are(n)),
    )
}

// ── Focus ──

/// The Focus timer's mode.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum FocusTimer {
    #[default]
    PerTask,
    Pomodoro,
    Off,
}

/// What the timer says of the session.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct FocusInput {
    /// A session is on, here or on another of my devices.
    pub active: bool,
    /// Read through from another device.
    pub elsewhere: bool,
    pub running: bool,
    pub timer: FocusTimer,
    pub on_break: bool,
    pub long_break: bool,
    /// The clock's number: time left (pomodoro), time so far (per task), 0 (off).
    pub big_clock: i64,
    /// The pomodoro block's length, seconds (0 otherwise).
    pub phase_seconds: i64,
    pub task_id: Option<String>,
    pub task_title: String,
    /// Tracked time that hasn't saved yet (being retried).
    pub unsaved: bool,
}

/// "4:12" under an hour, "1:04:12" from an hour on (`formatFocusClock`).
pub fn focus_clock(total_seconds: i64) -> String {
    let s = total_seconds.max(0);
    let (h, m, sec) = (s / 3600, (s % 3600) / 60, s % 60);
    if h > 0 {
        format!("{h}:{m:02}:{sec:02}")
    } else {
        format!("{m}:{sec:02}")
    }
}

fn title_of(input: &FocusInput) -> String {
    let t = input.task_title.trim();
    if t.is_empty() {
        "Untitled".into()
    } else {
        t.to_string()
    }
}

fn unsaved_capsule() -> LiveCapsule {
    let mut c = LiveCapsule::new(
        LiveKind::Focus,
        LiveIcon::CloudOff,
        "Focus time not saved yet",
    );
    c.spoken = "Focus time not saved yet, retrying, nothing is lost".into();
    c
}

fn on_break(input: &FocusInput) -> bool {
    input.timer == FocusTimer::Pomodoro && input.on_break
}

fn break_word(input: &FocusInput) -> &'static str {
    if input.long_break {
        "long break"
    } else {
        "break"
    }
}

fn joined(parts: &[Option<String>]) -> String {
    parts
        .iter()
        .flatten()
        .cloned()
        .collect::<Vec<_>>()
        .join(", ")
}

fn state_words(input: &FocusInput, with_unsaved: bool) -> [Option<String>; 3] {
    [
        (!input.running).then(|| "paused".into()),
        input.elsewhere.then(|| "on your other device".into()),
        (with_unsaved && input.unsaved).then(|| "time not saved yet".into()),
    ]
}

/// Focus's own clock: per task the time so far; pomodoro the time left, a cup on a break; paused,
/// a pause glyph; timer off, no clock. Then the task. Stopped with time unsaved, it says so.
pub fn focus_capsule(input: &FocusInput) -> Option<LiveCapsule> {
    if !input.active {
        return input.unsaved.then(unsaved_capsule);
    }
    input.task_id.as_ref()?;
    let title = title_of(input);
    let clock = (input.timer != FocusTimer::Off).then(|| focus_clock(input.big_clock));
    let icon = if !input.running {
        LiveIcon::Pause
    } else if on_break(input) {
        LiveIcon::Cup
    } else {
        LiveIcon::Timer
    };
    let said = match &clock {
        None => "timer off".to_string(),
        Some(c) if input.timer != FocusTimer::Pomodoro => format!("{c} so far"),
        Some(c) if on_break(input) => format!("{c} left of the {}", break_word(input)),
        Some(c) => format!("{c} left"),
    };
    let [paused, elsewhere, _] = state_words(input, false);
    let mut c = LiveCapsule::new(LiveKind::Focus, icon, title.clone());
    c.lead = clock.clone();
    c.compact = clock;
    c.spoken = joined(&[
        Some(format!("Focus on {title}")),
        Some(said),
        paused,
        elsewhere,
    ]);
    Some(c)
}

/// The Focus card's head: the task, then "18:42 left of 25 min", "4:12 so far" or "Timer off".
pub fn focus_card(input: &FocusInput) -> LiveCardHead {
    if !input.active {
        return head("Focus time not saved yet", "Retrying, nothing is lost.");
    }
    let clock = match input.timer {
        FocusTimer::Off => "Timer off".to_string(),
        FocusTimer::PerTask => format!("{} so far", focus_clock(input.big_clock)),
        FocusTimer::Pomodoro => {
            let minutes = ((input.phase_seconds as f64 / 60.0).round() as i64).max(1);
            let c = focus_clock(input.big_clock);
            if on_break(input) {
                format!("{c} left of {minutes} min {}", break_word(input))
            } else {
                format!("{c} left of {minutes} min")
            }
        }
    };
    let [a, b, c] = state_words(input, true);
    head(title_of(input), joined(&[Some(clock), a, b, c]))
}

// ── Agents ──

/// Your sessions that count, by state.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct AgentsInput {
    pub needs_you: usize,
    pub failed: usize,
    pub ready: usize,
    pub working: usize,
}

/// Only the most urgent state with its count: "2 need you", else "1 failed", else "1 ready",
/// else "4 working". The amber dot while any need you. None reporting: no capsule.
pub fn agents_capsule(input: &AgentsInput) -> Option<LiveCapsule> {
    let (count, words) = if input.needs_you > 0 {
        let w = if input.needs_you == 1 {
            "needs you"
        } else {
            "need you"
        };
        (input.needs_you, w)
    } else if input.failed > 0 {
        (input.failed, "failed")
    } else if input.ready > 0 {
        (input.ready, "ready")
    } else {
        (input.working, "working")
    };
    if count == 0 {
        return None;
    }
    let label = format!("{count} {words}");
    let mut c = LiveCapsule::new(LiveKind::Agents, LiveIcon::Bot, label.clone());
    c.compact = Some(count.to_string());
    c.dot = input.needs_you > 0;
    c.spoken = format!("Agents, {label}");
    Some(c)
}

/// The card's groups, most urgent first.
pub const AGENT_GROUPS: [AgentSessionState; 4] = [
    AgentSessionState::NeedsYou,
    AgentSessionState::Failed,
    AgentSessionState::Ready,
    AgentSessionState::Working,
];

/// A group's heading in the card.
pub fn group_words(state: AgentSessionState) -> &'static str {
    match state {
        AgentSessionState::NeedsYou => "Needs you",
        AgentSessionState::Failed => "Failed",
        AgentSessionState::Ready => "Ready",
        AgentSessionState::Working => "Working",
    }
}

/// Whether opening a row quiets it (Ready and Failed; Needs you stays until it stops needing you).
pub fn quieted_by_opening(state: AgentSessionState) -> bool {
    matches!(state, AgentSessionState::Ready | AgentSessionState::Failed)
}

/// What "opened" remembers: this report of this session. Not `updated_at`: posting the summary
/// touches it without a new report; each report pushes onto `earlier` or starts a new run.
pub fn agent_seen_key(s: &AgentSession) -> String {
    let at = s.earlier.first().map_or("", |l| l.at.as_str());
    format!("{}@{}@{}@{}", s.id, s.started_at, at, s.state.as_str())
}

/// One session in the card.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LiveAgentRow {
    pub id: String,
    pub task_id: String,
    pub task_title: String,
    pub agent: String,
    pub state: AgentSessionState,
    pub note: Option<String>,
    /// The agent's own link, web addresses only.
    pub link: Option<AgentSessionLink>,
    pub seen_key: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct LiveAgents {
    pub counts: AgentsInput,
    pub groups: Vec<(AgentSessionState, Vec<LiveAgentRow>)>,
}

fn web_link(links: &[AgentSessionLink]) -> Option<AgentSessionLink> {
    links
        .iter()
        .find(|l| {
            let u = l.url.to_ascii_lowercase();
            u.starts_with("http://") || u.starts_with("https://")
        })
        .cloned()
}

/// Your sessions on tasks that aren't closed, grouped and counted, newest report first in each
/// group. Ready and Failed drop out once opened here (`seen`) until they report again.
pub fn live_agents<'a>(
    sessions: &[AgentSession],
    me: Option<&str>,
    task_of: impl Fn(&str) -> Option<&'a Task>,
    seen: &HashSet<String>,
) -> LiveAgents {
    let Some(me) = me else {
        return LiveAgents::default();
    };
    let mut rows: Vec<(&str, LiveAgentRow)> = Vec::new();
    for s in sessions {
        if s.user_id != me || s.deleted_at.is_some() || s.stopped_at.is_some() {
            continue;
        }
        let Some(task) = task_of(&s.task_id) else {
            continue;
        };
        if task.deleted_at.is_some() || task.category().is_closed() {
            continue;
        }
        let seen_key = agent_seen_key(s);
        if quieted_by_opening(s.state) && seen.contains(&seen_key) {
            continue;
        }
        let title = task.title.trim();
        rows.push((
            s.updated_at.as_str(),
            LiveAgentRow {
                id: s.id.clone(),
                task_id: s.task_id.clone(),
                task_title: if title.is_empty() {
                    "Untitled".into()
                } else {
                    title.to_string()
                },
                agent: s.agent.clone(),
                state: s.state,
                note: s
                    .note
                    .as_deref()
                    .map(str::trim)
                    .filter(|n| !n.is_empty())
                    .map(str::to_string),
                link: web_link(&s.links),
                seen_key,
            },
        ));
    }
    // Newest report first; the id settles a tie, so every surface lists alike.
    rows.sort_by(|(ua, a), (ub, b)| ub.cmp(ua).then_with(|| a.id.cmp(&b.id)));
    let count = |st| rows.iter().filter(|(_, r)| r.state == st).count();
    let counts = AgentsInput {
        needs_you: count(AgentSessionState::NeedsYou),
        failed: count(AgentSessionState::Failed),
        ready: count(AgentSessionState::Ready),
        working: count(AgentSessionState::Working),
    };
    let groups = AGENT_GROUPS
        .iter()
        .map(|&st| {
            let g: Vec<LiveAgentRow> = rows
                .iter()
                .filter(|(_, r)| r.state == st)
                .map(|(_, r)| r.clone())
                .collect();
            (st, g)
        })
        .filter(|(_, g)| !g.is_empty())
        .collect();
    LiveAgents { counts, groups }
}

// ── The row ──

/// What each kind reads from its engine; None when it isn't live.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct LiveInputs {
    pub offline: Option<OfflineInput>,
    pub focus: Option<FocusInput>,
    pub agents: Option<AgentsInput>,
}

/// The capsules to show, in the fixed order; empty when nothing is live.
pub fn live_capsules(inputs: &LiveInputs) -> Vec<LiveCapsule> {
    let mut out: Vec<LiveCapsule> = [
        inputs.offline.as_ref().and_then(offline_capsule),
        inputs.focus.as_ref().and_then(focus_capsule),
        inputs.agents.as_ref().and_then(agents_capsule),
    ]
    .into_iter()
    .flatten()
    .collect();
    out.sort_by_key(|c| LiveKind::ORDER.iter().position(|k| *k == c.kind));
    out
}
