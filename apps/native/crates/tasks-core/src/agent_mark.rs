//! An agent's work as status, not conversation (`spine/agent-session.ts`, TV-D16): the row's quiet
//! mark ("Claude · working") and the line under a task's title. Pure; read-only from the sessions
//! the store already holds (who reads a session is the server's, RLS).
//!
//! The trap: ready and failed show on the task's line, never on its row; a closed task has no mark.

use jiff::Timestamp;
use moduo_contracts::model::{AgentSession, Task};
use moduo_contracts::vocab::AgentSessionState;

/// "No update for 40m" shows once a working session has been quiet this long.
pub const AGENT_SILENCE_MS: i64 = 30 * 60_000;

pub fn state_words(s: AgentSessionState) -> &'static str {
    match s {
        AgentSessionState::Working => "working",
        AgentSessionState::NeedsYou => "needs you",
        AgentSessionState::Ready => "ready for review",
        AgentSessionState::Failed => "failed",
    }
}

/// "step 3 of 5", or None.
pub fn step_words(step: Option<i64>, steps: Option<i64>) -> Option<String> {
    Some(format!("step {} of {}", step?, steps?))
}

/// Whose agent: the agent alone on your own, "Anna's Claude" on a teammate's (`agentWho`).
pub fn agent_who(
    s: &AgentSession,
    viewer: Option<&str>,
    owner: impl Fn(&str) -> Option<String>,
) -> String {
    if viewer == Some(s.user_id.as_str()) {
        return s.agent.clone();
    }
    let name = owner(&s.user_id)
        .map(|n| n.trim().to_string())
        .filter(|n| !n.is_empty());
    format!(
        "{}'s {}",
        name.as_deref().unwrap_or("A workspace member"),
        s.agent
    )
}

/// A task's live sessions, newest first.
pub fn sessions_for<'a>(sessions: &'a [AgentSession], task_id: &str) -> Vec<&'a AgentSession> {
    let mut out: Vec<_> = sessions
        .iter()
        .filter(|s| s.task_id == task_id && s.deleted_at.is_none())
        .collect();
    out.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    out
}

/// The row's mark for an open task with a working or needs-you session (`agentRowMark`).
pub fn agent_row_mark(
    sessions: &[&AgentSession],
    task: Option<&Task>,
    who: impl Fn(&AgentSession) -> String,
) -> Option<String> {
    if task.is_some_and(|t| t.category().is_closed()) {
        return None;
    }
    let best = sessions
        .iter()
        .filter(|s| s.deleted_at.is_none() && s.stopped_at.is_none())
        .filter(|s| {
            matches!(
                s.state,
                AgentSessionState::Working | AgentSessionState::NeedsYou
            )
        })
        .max_by(|a, b| a.updated_at.cmp(&b.updated_at))?;
    Some(format!("{} · {}", who(best), state_words(best.state)))
}

/// A mark's parts (`agentRowMarkParts`): who, what, and loud (needs you).
pub fn agent_row_mark_parts(mark: &str) -> (String, Option<String>, bool) {
    match mark.rfind(" · ") {
        None => (mark.to_string(), None, false),
        Some(at) => {
            let state = &mark[at + " · ".len()..];
            (
                mark[..at].to_string(),
                Some(state.to_string()),
                state == "needs you",
            )
        }
    }
}

/// "No update for 40m" for a working session quiet past 30 minutes (`silenceWords`).
pub fn silence_words(
    s: &AgentSession,
    now: Timestamp,
    age: &dyn Fn(&str) -> String,
) -> Option<String> {
    if s.state != AgentSessionState::Working || s.stopped_at.is_some() {
        return None;
    }
    let at = s.updated_at.parse::<Timestamp>().ok()?;
    (now.as_millisecond() - at.as_millisecond() >= AGENT_SILENCE_MS)
        .then(|| format!("No update for {}", age(&s.updated_at)))
}

/// The line under the title, as parts (`agentLineParts`); `age` is `formatAge`.
pub fn agent_line_parts(
    s: &AgentSession,
    now: Timestamp,
    who: &str,
    age: &dyn Fn(&str) -> String,
) -> Vec<String> {
    if s.stopped_at.is_some() {
        return vec![who.to_string(), "Stopped (key revoked)".into()];
    }
    let mut parts = vec![who.to_string()];
    let note = s.note.as_deref().map(str::trim).filter(|n| !n.is_empty());
    if s.state == AgentSessionState::Working {
        parts.push(note.unwrap_or("Working").to_string());
    } else {
        let w = state_words(s.state);
        let mut cap = w[..1].to_uppercase();
        cap.push_str(&w[1..]);
        parts.push(match note {
            Some(n) => format!("{cap}: {n}"),
            None => cap,
        });
    }
    if let Some(step) = step_words(s.step, s.steps) {
        parts.push(step);
    }
    match silence_words(s, now, age) {
        Some(silent) => parts.push(silent),
        None => {
            let a = age(&s.updated_at);
            parts.push(if a == "now" {
                "just now".into()
            } else {
                format!("{a} ago")
            });
        }
    }
    parts
}

/// The chip's words (`agentChip`) and whether it is loud (needs you).
pub fn agent_chip(
    s: &AgentSession,
    now: Timestamp,
    who: &str,
    age: &dyn Fn(&str) -> String,
) -> (String, bool) {
    if s.stopped_at.is_some() {
        return (format!("{who} · stopped"), false);
    }
    if let Some(silent) = silence_words(s, now, age) {
        let mut low = silent[..1].to_lowercase();
        low.push_str(&silent[1..]);
        return (format!("{who} · {low}"), false);
    }
    (
        format!("{who} · {}", state_words(s.state)),
        s.state == AgentSessionState::NeedsYou,
    )
}
