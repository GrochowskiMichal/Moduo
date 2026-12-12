//! The Now card's drawing (`focus-now-card.tsx` :126-330; old `focus_view.rs` `now_card`,
//! `focus_card.rs` `meta_line`, `description`, `subtasks`): the quiet line with Start, the title,
//! the description folded past `max-h-36` with "Show more", "Subtasks 1/3" over `--row-h` rows,
//! and Done ⏎ · Skip S · Hand off W.

use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_contracts::vocab::TaskStatus;
use moduo_tokens::Token;
use moduo_ui::primitives::{
    Button, ButtonSize, ButtonVariant, CompleteToggle, MetaCount, PriorityIcon,
};
use moduo_ui::rune::{self, El, Span};
use moduo_ui::text::{self, Family};
use moduo_ui::{icon, sp, theme, IconName, IconSize};

use super::card::{
    description_extent, files_word, fold_label, meta_line, project_color, subtask_progress,
    subtasks_of, title_of,
};
use crate::detail::rich_text::{blocks, inline, Block, Inline};
use crate::host::{on, on_tx, TasksHost};
use crate::ui::TasksUi;

/// A quiet `text-xs` line.
pub(super) fn xs(words: impl Into<String>, ink: Token) -> El {
    text::styled(words, text::body(Token::TextXs), ink)
}

/// A project's 6 px dot (`NavRowDot className="size-1.5"`).
pub(super) fn dot(color: Option<&str>) -> El {
    let hue = crate::rail::model::label_hue(moduo_tasks_core::sidebar::bucket_dot_color(color));
    rune::el()
        .size(sp(1.5), sp(1.5))
        .radius(sp(0.75))
        .fill(hue.color())
}

/// The description folds past `max-h-36`.
pub fn fold_height() -> f32 {
    sp(36.)
}

/// Whether a description is taller than the fold at the card's measure (`FoldedDescription`).
pub fn folds(description: &str) -> bool {
    let (rows, blocks) = description_extent(description);
    let line = theme::px(Token::TextSm) * text::companion_leading(Token::TextSm, &theme::tokens());
    line * rows as f32 + sp(2.) * blocks.saturating_sub(1) as f32 > fold_height()
}

/// The quiet line: project › section or parent · Due · files, the priority mark when high; Start
/// on the right (`focus-now-meta`, `focus-start`).
fn meta_view(t: &TasksUi, now: &Task) -> El {
    let s = &t.ctx.snapshot;
    let m = meta_line(now, s, &t.ctx.clock);
    let sep = |c: &str| xs(c.to_string(), Token::SubtleForeground);
    let mut line = rune::row()
        .grow(1.0)
        .min_w(0.0)
        .wrap()
        .items_center()
        .gaps(sp(0.5), sp(1.5))
        .child(dot(project_color(s, &m.project_id).as_deref()))
        .child(xs(m.project.clone(), Token::MutedForeground));
    if let Some(under) = &m.under {
        line = line
            .child(sep("›"))
            .child(xs(under.clone(), Token::MutedForeground));
    }
    if let Some(due) = &m.due {
        line = line
            .child(sep("·"))
            .child(xs(due.clone(), Token::MutedForeground).nowrap());
    }
    if m.files > 0 {
        line = line.child(sep("·")).child(
            MetaCount::new(
                IconName::Paperclip,
                i64::try_from(m.files).unwrap_or(0),
                files_word(m.files),
            )
            .key("focus-now-files")
            .build(),
        );
    }
    if m.high_priority {
        line = line.child(PriorityIcon::new(3).key("focus-now-priority").build());
    }
    let start = rune::row()
        .key("focus-start")
        .label("Start · Per task")
        .items_center()
        .gap(sp(1.5))
        .h(theme::px(Token::CtrlHSm))
        .px(sp(2.5))
        .radius(theme::px(Token::RadiusFull))
        .border(1.0, theme::c(Token::Hairline))
        .child(icon::icon_in(
            IconName::Play,
            IconSize::Xs,
            Token::Foreground,
        ))
        .child(xs("Start", Token::Foreground));
    rune::row()
        .key("focus-now-meta")
        .label(m.words())
        .w_full()
        .items_center()
        .gap(sp(2.))
        .min_h(theme::px(Token::CtrlHSm))
        .child(line)
        .child(start)
}

/// One block's words, its bold and links as spans.
fn prose_line(t: &str) -> El {
    let mut text = String::new();
    let mut spans = Vec::new();
    for p in inline(t) {
        let start = text.len();
        text.push_str(p.plain());
        match p {
            Inline::Bold(_) => spans.push(
                Span::new(start, text.len()).weight(theme::number(Token::FontWeightSemibold)),
            ),
            Inline::Link { .. } => spans.push(
                Span::new(start, text.len())
                    .color(theme::c(Token::Primary))
                    .underline(theme::c(Token::Primary)),
            ),
            Inline::Code(_) => spans.push(Span::new(start, text.len()).mono()),
            Inline::Text(_) => {}
        }
    }
    text::styled(text, text::body(Token::TextSm), Token::MutedForeground)
        .wrap()
        .spans(spans)
}

/// The description's blocks: paragraphs, then bullet or numbered items with their gutter.
fn prose(description: &str) -> Vec<El> {
    let lines: Vec<&str> = description.split('\n').collect();
    let all = blocks(&lines);
    let count = all.len();
    let is_item = |b: Option<&Block>| matches!(b, Some(Block::Item(..) | Block::SubItem(..)));
    let items: Vec<bool> = all.iter().map(|b| is_item(Some(b))).collect();
    all.into_iter()
        .enumerate()
        .filter_map(|(i, b)| {
            // `.desc-li + .desc-li` sits 2 px under the item above; a list or paragraph ends 8 px.
            let gap = if i + 1 == count {
                0.0
            } else if items[i] && items[i + 1] {
                sp(0.5)
            } else {
                sp(2.)
            };
            let el = match b {
                Block::Para(t) => prose_line(&t),
                Block::Quote(t) => prose_line(&format!("> {t}")),
                Block::Item(m, t) | Block::SubItem(m, t) => {
                    let gutter = if m == "•" {
                        rune::el()
                            .w(sp(3.5))
                            .pt(theme::px(Token::TextSm) * 0.7) // design-literal: `top: 0.7em`
                            .pl(sp(0.75))
                            .child(
                                rune::el()
                                    .size(sp(1.), sp(1.))
                                    .radius(sp(0.5))
                                    .fill(theme::c(Token::SubtleForeground)),
                            )
                    } else {
                        rune::el().w(sp(5.)).child(text::styled(
                            m,
                            text::body(Token::TextSm),
                            Token::SubtleForeground,
                        ))
                    };
                    rune::row()
                        .w_full()
                        .items_start()
                        .child(gutter)
                        .child(rune::el().grow(1.0).min_w(0.0).child(prose_line(&t)))
                }
                Block::Code(_) => return None,
            };
            Some(rune::col().w_full().mb(gap).child(el))
        })
        .collect()
}

/// About six lines, then "Show more" (`FoldedDescription`): text-sm, muted, the lower 40 % fading
/// into the card while folded.
fn description_view<S: TasksHost>(t: &TasksUi, now: &Task) -> El {
    let expanded = t.focus.expanded.as_deref() == Some(now.id.as_str());
    let tall = folds(&now.description);
    let folded = tall && !expanded;
    let mut body = rune::col()
        .key("focus-description")
        .label("Description")
        .w_full()
        .children(prose(&now.description));
    if folded {
        body = body
            .h(fold_height())
            .clip_fade(0.0, 0.0, 0.0, fold_height() * 0.4); // design-literal: mask-b-from-60%
    }
    let mut col = rune::col().w_full().items_start().child(body);
    if tall {
        let id = now.id.clone();
        let label = fold_label(expanded);
        col = col.child(moduo_ui::style::ring(
            rune::el()
                .key("focus-description-more")
                .role("button")
                .label(label)
                .focusable(true)
                .press_on_return()
                .mt(sp(1.))
                // The inline button sits in the body's 24 px line box, not its own 16 px one.
                .py(sp(0.375))
                .child(xs(label, Token::MutedForeground))
                .on_press(on::<S>(move |t| t.focus.toggle_expanded(&id))),
        ));
    }
    col
}

/// The subtasks as a checklist (`SubtaskChecklist`): "Subtasks 1/3" over `--row-h` rows.
fn subtasks_view<S: TasksHost>(t: &TasksUi, subs: &[Arc<Task>]) -> El {
    let progress = subtask_progress(subs);
    let head = rune::row()
        .key("focus-subtasks")
        .label(format!("Subtasks {progress}"))
        .child(xs("Subtasks", Token::MutedForeground))
        .child(xs(format!(" {progress}"), Token::SubtleForeground));
    let rows = subs.iter().map(|st| {
        let done = st.status == TaskStatus::Done;
        let id = st.id.clone();
        let words = title_of(st);
        let len = words.len();
        let mut title = text::styled(
            words.clone(),
            text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
            if done {
                Token::MutedForeground
            } else {
                Token::Foreground
            },
        );
        if done {
            title = title.strike(0, len, None);
        }
        rune::row()
            .key(format!("focus-subtask-{}", st.id))
            .label(words)
            .w_full()
            .items_center()
            .gap(sp(2.))
            .min_h(theme::px(Token::RowH))
            .px(sp(1.5))
            .radius(theme::px(Token::RadiusMd))
            .hover_fill(theme::c(Token::StateHover))
            .child(
                rune::row()
                    .size(sp(4.), sp(4.))
                    .items_center()
                    .justify_center()
                    .child(
                        CompleteToggle::new(format!("focus-subtask-{}-check", st.id), done)
                            .disabled(!*t.ctx.can_edit)
                            .on_toggle(on::<S>(move |t| t.focus.check(&id, &t.ctx, &mut t.out)))
                            .build(),
                    ),
            )
            .child(rune::el().grow(1.0).min_w(0.0).child(title))
    });
    rune::col()
        .w_full()
        .gap(sp(1.))
        .child(head)
        .child(rune::col().w_full().children(rows))
}

/// The Now card (`focus-now`): `card::meta_line` and Start, the title, the folded description,
/// the subtasks, and Done ⏎ · Skip S · Hand off W.
pub fn now_card_view<S: TasksHost>(t: &TasksUi, now: &Task) -> El {
    let subs = subtasks_of(&t.ctx.snapshot, &now.id);
    let title = text::styled(
        title_of(now),
        text::snug(text::font(
            Family::Sans,
            Token::Text2xl,
            Token::FontWeightRegular,
        )),
        Token::Foreground,
    )
    .wrap();
    let mut head = rune::col()
        .w_full()
        .gap(sp(2.))
        .child(rune::el().key("focus-now-title").w_full().child(title));
    if !now.description.trim().is_empty() {
        head = head.child(description_view::<S>(t, now));
    }
    let mut card = rune::col()
        .key("focus-now")
        .label(title_of(now))
        .w_full()
        .gap(sp(3.))
        // The 1 px border sits outside the padding, as CSS's border-box draws it.
        .px(sp(5.) + 1.0) // design-literal: border width
        .py(sp(4.) + 1.0) // design-literal: border width
        .radius(theme::px(Token::RadiusLg))
        .border(1.0, theme::c(Token::Border))
        .fill(theme::c(Token::Card))
        .child(meta_view(t, now))
        .child(head);
    if !subs.is_empty() {
        card = card.child(subtasks_view::<S>(t, &subs));
    }
    if *t.ctx.can_edit {
        let id = now.id.clone();
        let button = |key: &str, label: &str, variant: ButtonVariant, hint: (&str, &str)| {
            Button::new(label.to_string())
                .key(key.to_string())
                .size(ButtonSize::Sm)
                .variant(variant)
                .key_hint(hint.0.to_string(), hint.1.to_string())
        };
        card = card.child(
            rune::row()
                .key("focus-actions")
                .wrap()
                .items_center()
                .gap(sp(2.))
                .pt(sp(1.))
                .child(
                    button(
                        "focus-done",
                        "Done",
                        ButtonVariant::Default,
                        ("focus-done-key", "⏎"),
                    )
                    .on_press(on::<S>(|t| t.focus.done(&t.ctx, &mut t.out)))
                    .build(),
                )
                .child(
                    button(
                        "focus-skip",
                        "Skip",
                        ButtonVariant::Secondary,
                        ("focus-skip-key", "S"),
                    )
                    .on_press(on::<S>(|t| t.focus.skip(&t.ctx, &mut t.out)))
                    .build(),
                )
                .child(
                    button(
                        "focus-hand-off-btn",
                        "Hand off",
                        ButtonVariant::Ghost,
                        ("focus-hand-off-key", "W"),
                    )
                    .on_press_tx(on_tx::<S>(move |t| {
                        t.focus.open_hand_off(&id, &t.ctx, &mut t.out)
                    }))
                    .build(),
                ),
        );
    }
    card
}
