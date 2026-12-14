//! An agent's work on a task (`task-row.tsx` `RowAgentMark` :721, `task-agent-session.tsx`,
//! TV-D16): the row's quiet mark ("Claude · working", the text colour when it needs you) and the
//! session lines under a task's title: a chip, one sentence, its links. Read-only from the store's
//! sessions; status, not conversation (no reply box).
//!
//! The trap: rows are plain elements built from facts, so the mark is a function, never an entity.

use moduo_contracts::model::AgentSession;
use moduo_tasks_core::agent_mark::{
    agent_chip, agent_line_parts, agent_row_mark_parts, agent_who, sessions_for,
};
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, SharedString};
use moduo_ui::space::sp;
use moduo_ui::theme;

use crate::words::{format_age, Clock};

/// The row's mark: a dot, who and what; the full mark is its label.
/// How much faster an agent's mark gives way than the counts beside it.
const AGENT_FIRST: f32 = 1000.;

pub fn row_agent_mark(id: &str, mark: &str, cx: &App) -> AnyElement {
    let (who, state, loud) = agent_row_mark_parts(mark);
    let tone = theme::color(
        cx,
        if loud {
            Token::Foreground
        } else {
            Token::MutedForeground
        },
    );
    // As the title cell narrows it says less (React's `@container/title` queries): under 16rem
    // its agent alone, under 12rem the dot.
    let cell = moduo_ui::primitives::row_cell_width(&crate::row::row_id(id), cx).map(f32::from);
    let rem = 16.; // design-literal: CSS rem, the container queries' unit
    let words = match (state, cell) {
        (_, Some(w)) if w < 12. * rem => String::new(),
        (Some(_), Some(w)) if w < 16. * rem => who,
        (Some(s), _) => format!("{who} · {s}"),
        (None, _) => who,
    };
    findable(
        div()
            .id(SharedString::from(format!("row-agent-{id}")))
            .aria_label(SharedString::from(mark.to_string())),
    )
    // Its words give way before any count, down to the dot (`min-w-3`, MOD-125): it shrinks far
    // faster than the counts beside it.
    .flex()
    .flex_shrink(AGENT_FIRST)
    .min_w(sp(3.))
    .overflow_hidden()
    .items_center()
    .gap(sp(1.5))
    .text_color(tone)
    .child(div().flex_none().size(sp(1.5)).rounded_full().bg(tone))
    .when(!words.is_empty(), |el| {
        el.child(
            div()
                .min_w_0()
                .flex()
                .child(moduo_ui::text::Label::new(words).truncate()),
        )
    })
    .into_any_element()
}

/// A task's session lines, newest first; None when it has none.
pub fn agent_session_lines(
    sessions: &[AgentSession],
    task_id: &str,
    viewer: Option<&str>,
    owner_name: &dyn Fn(&str) -> Option<String>,
    clock: &Clock,
    cx: &App,
) -> Option<AnyElement> {
    let mine = sessions_for(sessions, task_id);
    if mine.is_empty() {
        return None;
    }
    let fg = theme::color(cx, Token::Foreground);
    let muted = theme::color(cx, Token::MutedForeground);
    let now = clock.now.timestamp();
    let age = |iso: &str| format_age(iso, clock);
    let mut out = div().flex().flex_col().gap(sp(1.)).pl(sp(6.));
    for s in mine {
        let who = agent_who(s, viewer, owner_name);
        let (chip, loud) = agent_chip(s, now, &who, &age);
        let sentence = agent_line_parts(s, now, &who, &age)[1..].join(" · ");
        let line = agent_line_parts(s, now, &who, &age).join(" · ");
        let links = s.links.iter().map(|l| {
            let words = l
                .label
                .as_deref()
                .map(str::trim)
                .filter(|w| !w.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| l.url.clone());
            div().text_color(muted).child(format!("{words} ↗"))
        });
        out = out.child(
            findable(
                div()
                    .id(SharedString::from(format!("agent-session-{}", s.id)))
                    .aria_label(SharedString::from(line)),
            )
            .flex()
            .flex_wrap()
            .items_center()
            .gap(sp(2.))
            .child(div().text_color(if loud { fg } else { muted }).child(chip))
            .child(div().text_color(fg).child(sentence))
            .children(links),
        );
    }
    Some(out.into_any_element())
}
