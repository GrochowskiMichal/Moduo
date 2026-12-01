//! The task row (`task-row.tsx`, its cells in `task-row-cells.tsx` and `task-meta.tsx`), read-only:
//! status glyph · title · quiet counts · project …… date. The trap: GPUI redraws the whole list
//! entity, so a row is a plain element built from its facts and the list's columns, with no
//! entity, state or store of its own; the title is the one track that gives way when narrow.

use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, App, SharedString};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::primitives::{MetaCount, Row};
use moduo_ui::space::sp;
use moduo_ui::theme;

use crate::columns::RowColumns;
use crate::facts::{Glyph, RowFacts};

/// The row's element id: `task-<id>`, its parts `task-<id>-title`, `task-<id>-glyph`.
pub fn row_id(task_id: &str) -> SharedString {
    format!("task-{task_id}").into()
}

fn glyph_icon(glyph: Glyph) -> (IconName, Token) {
    match glyph {
        Glyph::Backlog => (IconName::Circle, Token::SubtleForeground),
        Glyph::Todo => (IconName::Circle, Token::MutedForeground),
        Glyph::InProgress => (IconName::Loader2, Token::Warning),
        Glyph::Done => (IconName::CircleCheck, Token::Success),
        Glyph::WontDo => (IconName::OctagonX, Token::SubtleForeground),
    }
}

/// One read-only task row from its facts.
pub fn task_row(f: &RowFacts, cols: &RowColumns, cx: &App) -> Row {
    let id = row_id(&f.id);
    let (icon, tone) = glyph_icon(f.glyph);
    let glyph = findable(
        div()
            .id(SharedString::from(format!("{id}-glyph")))
            .aria_label(f.status_name.clone()),
    )
    .flex()
    .items_center()
    .justify_center()
    .child(
        Icon::new(icon)
            .size(IconSize::Sm)
            .color(theme::color(cx, tone)),
    );

    let mut meta = div().flex().items_center().gap(sp(2.5));
    if f.blocked {
        meta = meta.child(
            findable(
                div()
                    .id(SharedString::from(format!("{id}-blocked")))
                    .aria_label(SharedString::from("Blocked")),
            )
            .text_color(theme::color(cx, Token::MutedForeground))
            .child("Blocked"),
        );
    }
    if let Some(mark) = &f.agent {
        meta = meta.child(crate::agent_session::row_agent_mark(&f.id, mark, cx));
    }
    if f.attachments > 0 {
        meta = meta.child(MetaCount::new(
            IconName::Paperclip,
            f.attachments as i64,
            if f.attachments == 1 { "file" } else { "files" },
        ));
    }
    if f.comments > 0 {
        meta = meta.child(MetaCount::new(
            IconName::MessageSquare,
            f.comments as i64,
            if f.comments == 1 {
                "comment"
            } else {
                "comments"
            },
        ));
    }
    if let Some((done, total)) = f.progress {
        meta = meta.child(
            findable(
                div()
                    .id(SharedString::from(format!("{id}-subtasks")))
                    .aria_label(SharedString::from(format!(
                        "{done} of {total} subtasks done"
                    ))),
            )
            .flex()
            .items_center()
            .gap(sp(0.5))
            .text_color(theme::color(cx, Token::MutedForeground))
            .child(Icon::new(IconName::CornerDownRight).size(IconSize::Xs))
            .child(format!("{done}/{total}")),
        );
    }
    if let Some(project) = &f.project {
        meta = meta.child(
            findable(
                div()
                    .id(SharedString::from(format!("{id}-project")))
                    .aria_label(SharedString::from(format!("Project: {project}"))),
            )
            .text_color(theme::color(cx, Token::MutedForeground))
            .whitespace_nowrap()
            .child(project.clone()),
        );
    }

    let mut row = Row::new(id.clone())
        .done(f.done)
        .lead(glyph)
        .title(f.title.clone())
        .meta(meta);
    if cols.date {
        let cell = f.date.as_ref().map(|d| {
            let tone = if d.drifted {
                Token::Foreground
            } else {
                Token::MutedForeground
            };
            findable(
                div()
                    .id(SharedString::from(format!("{id}-date")))
                    .aria_label(SharedString::from(d.description.clone())),
            )
            .text_color(theme::color(cx, tone))
            .child(d.label.clone())
        });
        row = row.column(div().flex_none().children(cell));
    }
    row
}
