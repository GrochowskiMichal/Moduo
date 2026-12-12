//! An agent's work on a task (`task-row.tsx` `RowAgentMark` :721, `task-agent-session.tsx`,
//! TV-D16): the row's quiet mark ("Claude · working", the text colour when it needs you) and the
//! session lines above the open task in the right pane: a chip, one sentence, its links.
//! Read-only from the store's sessions; status, not conversation (old `agent_session.rs`).
//!
//! The trap: rows are drawn from facts, so the mark is a function, never state.

use moduo_contracts::model::AgentSession;
use moduo_tasks_core::agent_mark::{
    agent_chip, agent_line_parts, agent_row_mark_parts, agent_who, sessions_for,
};

use crate::ui::Ctx;
use crate::words::{format_age, Clock};

/// The row mark's words for a title cell `cell_rem` wide (in CSS rem; None unmeasured): under
/// 16rem its agent alone, under 12rem the dot (React's `@container/title` queries). Returns the
/// words and whether it is loud (needs you).
pub fn row_agent_words(mark: &str, cell_rem: Option<f32>) -> (String, bool) {
    let (who, state, loud) = agent_row_mark_parts(mark);
    let words = match (state, cell_rem) {
        (_, Some(w)) if w < 12. => String::new(),
        (Some(_), Some(w)) if w < 16. => who,
        (Some(s), _) => format!("{who} · {s}"),
        (None, _) => who,
    };
    (words, loud)
}

/// One session line: its id ("agent-session-<id>"), its whole line as the label, the chip and
/// whether it is loud, the sentence, and its links' words ("PR #12 ↗").
#[derive(Clone, Debug, PartialEq)]
pub struct AgentLine {
    pub id: String,
    pub label: String,
    pub chip: String,
    pub loud: bool,
    pub sentence: String,
    pub links: Vec<String>,
}

/// A task's session lines, newest first (empty when it has none).
pub fn agent_lines(
    sessions: &[AgentSession],
    task_id: &str,
    viewer: Option<&str>,
    owner_name: &dyn Fn(&str) -> Option<String>,
    clock: &Clock,
) -> Vec<AgentLine> {
    let now = clock.now.timestamp();
    let age = |iso: &str| format_age(iso, clock);
    sessions_for(sessions, task_id)
        .into_iter()
        .map(|s| {
            let who = agent_who(s, viewer, owner_name);
            let (chip, loud) = agent_chip(s, now, &who, &age);
            let parts = agent_line_parts(s, now, &who, &age);
            AgentLine {
                id: format!("agent-session-{}", s.id),
                label: parts.join(" · "),
                sentence: parts[1.min(parts.len())..].join(" · "),
                chip,
                loud,
                links: s
                    .links
                    .iter()
                    .map(|l| {
                        let words = l
                            .label
                            .as_deref()
                            .map(str::trim)
                            .filter(|w| !w.is_empty())
                            .map_or_else(|| l.url.clone(), str::to_string);
                        format!("{words} ↗")
                    })
                    .collect(),
            }
        })
        .collect()
}

/// The open task's session lines for the right pane (the cursor's task, read as the person).
pub fn pane_agent_lines(ctx: &Ctx) -> Vec<AgentLine> {
    let Some(id) = ctx.cursor.as_deref() else {
        return Vec::new();
    };
    let people = &ctx.people;
    agent_lines(
        &ctx.snapshot.agent_sessions,
        id,
        ctx.user(),
        &|uid| people.get(uid).cloned().filter(|n| !n.is_empty()),
        &ctx.clock,
    )
}
