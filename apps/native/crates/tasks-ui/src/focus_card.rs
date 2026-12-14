//! The Now card (`focus-now-card.tsx` :126-330): one quiet line (project › section or parent · Due ·
//! files, the priority mark when high) with Start on the right, the title, the folded description
//! and "Show more", "Subtasks 1/3" over --row-h rows, and Done ⏎ · Skip S · Hand off W. Apart from
//! `focus_view.rs` to keep it under 32 KB.

use moduo_contracts::model::Task;
use moduo_contracts::vocab::{PriorityLevel, TaskStatus};
use moduo_tasks_store::store::Snapshot;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, SharedString};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::primitives::{CompleteToggle, MetaCount, PriorityIcon};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

use crate::words::Clock;

/// The description folds past `max-h-36`.
pub(crate) fn fold_height() -> moduo_ui::gpui::Pixels {
    sp(36.)
}

pub(crate) fn title_of(t: &Task) -> String {
    if t.title.is_empty() {
        "Untitled".into()
    } else {
        t.title.clone()
    }
}

/// A quiet `text-xs` span in a face.
pub(crate) fn xs<E: Styled>(el: E, cx: &App) -> E {
    text::font(
        el,
        Family::Sans,
        Token::TextXs,
        Token::FontWeightRegular,
        cx,
    )
}

/// A project's 6 px dot (`NavRowDot className="size-1.5"`).
pub(crate) fn dot(s: &Snapshot, bucket_id: &str, cx: &App) -> AnyElement {
    let color = s
        .buckets
        .iter()
        .find(|b| b.id == bucket_id)
        .and_then(|b| b.color.as_deref())
        .map(Some)
        .unwrap_or(None);
    let hue = crate::rail::label_hue(moduo_tasks_core::sidebar::bucket_dot_color(color));
    div()
        .flex_none()
        .size(sp(1.5))
        .rounded_full()
        .bg(hue.color(cx))
        .into_any_element()
}

pub(crate) fn project_name(s: &Snapshot, bucket_id: &str) -> String {
    s.buckets
        .iter()
        .find(|b| b.id == bucket_id)
        .map_or_else(|| "Private project".to_string(), |b| b.name.clone())
}

/// "Mon": the due day in the one grammar (`formatDay`).
fn due_word(t: &Task, clock: &Clock) -> Option<String> {
    let tz = clock.now.time_zone().clone();
    let day = match t.due_date.as_deref() {
        Some(d) => d
            .parse::<jiff::Timestamp>()
            .ok()?
            .to_zoned_datetime(tz)
            .date(),
        None => t.due_on.as_deref()?.parse::<jiff::civil::Date>().ok()?,
    };
    Some(moduo_ui::dates::format_day(day, clock.now.date()))
}

/// The quiet line's words and its marks.
pub(crate) fn meta_line(t: &Task, s: &Snapshot, clock: &Clock, cx: &App) -> AnyElement {
    let subtle = theme::color(cx, Token::SubtleForeground);
    let sep = |c: &str| {
        div()
            .flex_none()
            .text_color(subtle)
            .child(text::Label::new(c.to_string()))
    };
    let mut words = vec![project_name(s, &t.bucket_id)];
    let parent = t
        .parent_id
        .as_deref()
        .and_then(|p| s.tasks.iter().find(|x| x.id == p));
    let section = if parent.is_none() {
        t.section_id.clone().flatten().and_then(|id| {
            s.sections
                .iter()
                .find(|x| x.id == id && x.project_id == t.bucket_id)
                .map(|x| x.name.clone())
        })
    } else {
        None
    };
    let mut line = div()
        .flex_1()
        .min_w_0()
        .flex()
        .flex_wrap()
        .items_center()
        .gap_x(sp(1.5))
        .gap_y(sp(0.5))
        .child(crate::focus_card::dot(s, &t.bucket_id, cx))
        .child(
            div()
                .min_w_0()
                .child(text::Label::new(project_name(s, &t.bucket_id))),
        );
    if let Some(under) = parent.map(title_of).or(section) {
        words.push(under.clone());
        line = line
            .child(sep("›"))
            .child(div().min_w_0().child(text::Label::new(under)));
    }
    if let Some(due) = due_word(t, clock) {
        let w = format!("Due {due}");
        words.push(w.clone());
        line = line
            .child(sep("·"))
            .child(div().whitespace_nowrap().child(text::Label::new(w)));
    }
    let files = s.attachment_counts.get(&t.id).copied().unwrap_or(0);
    if files > 0 {
        words.push(format!(
            "{files} {}",
            if files == 1 { "file" } else { "files" }
        ));
        line = line.child(sep("·")).child(MetaCount::new(
            IconName::Paperclip,
            i64::try_from(files).unwrap_or(0),
            if files == 1 { "file" } else { "files" },
        ));
    }
    if t.priority == Some(PriorityLevel::High) {
        words.push("High priority".into());
        line = line.child(PriorityIcon::new(3));
    }
    let start = xs(div(), cx)
        .flex_none()
        .flex()
        .items_center()
        .gap(sp(1.5))
        .h(theme::px(cx, Token::CtrlHSm))
        .px(sp(2.5))
        .rounded_full()
        .border_1()
        .border_color(theme::color(cx, Token::Hairline))
        .text_color(theme::color(cx, Token::Foreground))
        .child(Icon::new(IconName::Play).size(IconSize::Xs))
        .child(text::Label::new("Start"));
    findable(
        div()
            .id("focus-now-meta")
            .aria_label(SharedString::from(words.join(" · "))),
    )
    .flex()
    .items_center()
    .gap(sp(2.))
    .min_h(theme::px(cx, Token::CtrlHSm))
    .child(xs(line, cx).text_color(theme::color(cx, Token::MutedForeground)))
    .child(
        findable(div().id("focus-start").aria_label("Start · Per task"))
            .flex_none()
            .child(start),
    )
    .into_any_element()
}

/// The description's blocks, each paragraph or item one wrapping text with its bold and links as
/// runs (Chromium sets a line's words at their exact advances; a word per element drifts). Text
/// with references or code goes through the pane's blocks.
fn prose(lines: &[&str], s: &Snapshot, cx: &App) -> Vec<AnyElement> {
    use crate::rich_text::{blocks, inline, Block, Inline};
    use moduo_ui::gpui::{FontWeight, HighlightStyle, StyledText, UnderlineStyle};
    // A block with a reference or code keeps the pane's word-by-word blocks.
    let special = |t: &str| t.contains('`') || t.contains("moduo://");
    let subtle = theme::color(cx, Token::SubtleForeground);
    let primary = theme::color(cx, Token::Primary);
    let styled = |t: &str| {
        let mut text = String::new();
        let mut marks: Vec<(std::ops::Range<usize>, HighlightStyle)> = Vec::new();
        for p in inline(t) {
            let start = text.len();
            text.push_str(p.plain());
            let range = start..text.len();
            match p {
                Inline::Bold(_) => marks.push((
                    range,
                    HighlightStyle {
                        font_weight: Some(FontWeight::SEMIBOLD),
                        ..HighlightStyle::default()
                    },
                )),
                Inline::Link { .. } => marks.push((
                    range,
                    HighlightStyle {
                        color: Some(primary),
                        underline: Some(UnderlineStyle {
                            thickness: moduo_ui::gpui::px(1.), // design-literal: a 1 px underline
                            ..UnderlineStyle::default()
                        }),
                        ..HighlightStyle::default()
                    },
                )),
                _ => {}
            }
        }
        StyledText::new(text).with_highlights(marks)
    };
    let all = blocks(lines);
    let count = all.len();
    let mut out: Vec<AnyElement> = Vec::new();
    let mut list: Vec<AnyElement> = Vec::new();
    let flush = |list: &mut Vec<AnyElement>, out: &mut Vec<AnyElement>, last: bool| {
        if !list.is_empty() {
            out.push(
                div()
                    .flex()
                    .flex_col()
                    .gap(sp(0.5))
                    .when(!last, |el| el.mb(sp(2.)))
                    .children(std::mem::take(list))
                    .into_any_element(),
            );
        }
    };
    for (i, b) in all.into_iter().enumerate() {
        let last = i + 1 == count;
        // The card reads nesting and quotes as it did before they parsed (its own layout).
        let b = match b {
            Block::SubItem(m, t) => Block::Item(m, t),
            Block::Quote(t) => Block::Para(format!("> {t}")),
            b => b,
        };
        match b {
            Block::Para(t) if special(&t) => {
                flush(&mut list, &mut out, false);
                out.push(
                    div()
                        .when(!last, |el| el.mb(sp(2.)))
                        .children(crate::detail_description::blocks_view(&[t.as_str()], s, cx))
                        .into_any_element(),
                );
            }
            Block::Item(marker, t) if special(&t) => {
                let line = format!("{marker} {t}");
                let line = if marker == "•" {
                    format!("- {t}")
                } else {
                    line
                };
                list.extend(crate::detail_description::blocks_view(
                    &[line.as_str()],
                    s,
                    cx,
                ));
            }
            Block::Para(t) => {
                flush(&mut list, &mut out, false);
                out.push(
                    div()
                        .when(!last, |el| el.mb(sp(2.)))
                        .child(styled(&t))
                        .into_any_element(),
                );
            }
            Block::Item(marker, t) => {
                let numbered = marker != "•";
                let gutter = if numbered {
                    div()
                        .absolute()
                        .left_0()
                        .top_0()
                        .w(sp(4.))
                        .text_color(subtle)
                        .child(marker)
                } else {
                    div()
                        .absolute()
                        .left(sp(0.75))
                        .top(theme::px(cx, Token::TextSm) * 0.7) // design-literal: top 0.7em
                        .size(sp(1.))
                        .rounded_full()
                        .bg(subtle)
                };
                list.push(
                    div()
                        .relative()
                        .pl(if numbered { sp(5.) } else { sp(3.5) })
                        .child(gutter)
                        .child(styled(&t))
                        .into_any_element(),
                );
            }
            Block::Code(_) | Block::SubItem(..) | Block::Quote(_) => {}
        }
    }
    flush(&mut list, &mut out, true);
    out
}

/// About six lines, then "Show more" (`FoldedDescription`): text-sm, muted, the lower 40 % fading
/// into the card while folded.
pub(crate) fn description(
    t: &Task,
    s: &Snapshot,
    expanded: bool,
    on_toggle: impl Fn(&mut moduo_ui::gpui::Window, &mut App) + 'static,
    cx: &App,
) -> AnyElement {
    let lines: Vec<&str> = t.description.split('\n').collect();
    // What the text would take at the card's measure: a line per ~90 characters, and the gap
    // between blocks (`folds`: scrollHeight past the box).
    let line_h =
        theme::px(cx, Token::TextSm) * text::companion_leading(Token::TextSm, theme::tokens(cx));
    let rows: usize = lines
        .iter()
        .filter(|l| !l.trim().is_empty())
        .map(|l| l.chars().count().div_ceil(90).max(1)) // design-literal: characters a line holds
        .sum();
    let blocks = lines.iter().filter(|l| !l.trim().is_empty()).count();
    let tall = line_h * rows as f32 + sp(2.) * blocks.saturating_sub(1) as f32;
    let folds = tall > fold_height();
    let folded = folds && !expanded;
    let card = theme::color(cx, Token::Card);
    let mut clear = card;
    clear.a = 0.;
    let body = text::font(
        findable(div().id("focus-description").aria_label("Description")),
        Family::Sans,
        Token::TextSm,
        Token::FontWeightRegular,
        cx,
    )
    .relative()
    .w_full()
    .flex()
    .flex_col()
    .text_color(theme::color(cx, Token::MutedForeground))
    .when(folded, |el| el.h(fold_height()).overflow_hidden())
    .children(prose(&lines, s, cx))
    .when(folded, |el| {
        el.child(
            div()
                .absolute()
                .left_0()
                .right_0()
                .bottom_0()
                .h(fold_height() * 0.4) // design-literal: mask-b-from-60%
                .bg(moduo_ui::gpui::linear_gradient(
                    180.,
                    moduo_ui::gpui::linear_color_stop(clear, 0.),
                    moduo_ui::gpui::linear_color_stop(card, 1.),
                )),
        )
    });
    let toggle = folds.then(|| {
        let label = if expanded { "Show less" } else { "Show more" };
        xs(
            findable(
                div()
                    .id("focus-description-more")
                    .aria_label(SharedString::from(label)),
            )
            .mt(sp(1.))
            // An inline button in a block: its line box takes the body's 24 px strut, 3.5 px
            // more under the text-xs line.
            .mb(moduo_ui::gpui::px(4.5)), // design-literal: the strut's extra under the line, and the pixel above
            cx,
        )
        .text_color(theme::color(cx, Token::MutedForeground))
        .hover(|st| st.text_color(theme::color(cx, Token::Foreground)))
        .cursor_pointer()
        .child(label)
        .on_click(move |_, w, cx| on_toggle(w, cx))
    });
    div()
        .flex()
        .flex_col()
        .items_start()
        // The editor's first line sits a pixel higher than GPUI sets it under the title.
        .mt(moduo_ui::gpui::px(-1.)) // design-literal: a pixel up, as the web's first line
        .child(body)
        .children(toggle)
        .into_any_element()
}

/// The subtasks as a checklist (`SubtaskChecklist`): "Subtasks 1/3" over --row-h rows.
pub(crate) fn subtasks(
    subs: &[Task],
    can_edit: bool,
    on_toggle: impl Fn(String, &mut moduo_ui::gpui::Window, &mut App) + Clone + 'static,
    cx: &App,
) -> AnyElement {
    let done = subs.iter().filter(|t| t.status == TaskStatus::Done).count();
    let progress = format!("{done}/{}", subs.len());
    let head = xs(
        findable(
            div()
                .id("focus-subtasks")
                .aria_label(SharedString::from(format!("Subtasks {progress}"))),
        ),
        cx,
    )
    .flex()
    .text_color(theme::color(cx, Token::MutedForeground))
    .child(text::Label::new("Subtasks"))
    .child(
        text::tabular(div())
            .text_color(theme::color(cx, Token::SubtleForeground))
            .child(text::Label::new(format!(" {progress}"))),
    );
    let hover = theme::color(cx, Token::StateHover);
    let rows = subs.iter().map(|st| {
        let is_done = st.status == TaskStatus::Done;
        let id = st.id.clone();
        let toggle = on_toggle.clone();
        findable(
            div()
                .id(SharedString::from(format!("focus-subtask-{}", st.id)))
                .aria_label(SharedString::from(title_of(st))),
        )
        .flex()
        .items_center()
        .gap(sp(2.))
        .min_h(theme::px(cx, Token::RowH))
        .px(sp(1.5))
        .rounded(theme::px(cx, Token::RadiusMd))
        .hover(move |s| s.bg(hover))
        .child(
            // The toggle's hit pad hangs outside its 16 px: a 16 px slot keeps the circle there.
            div()
                .flex_none()
                .size(sp(4.))
                .flex()
                .items_center()
                .justify_center()
                .child(
                    CompleteToggle::new(
                        SharedString::from(format!("focus-subtask-{}-check", st.id)),
                        is_done,
                    )
                    .disabled(!can_edit)
                    .on_toggle(move |w, cx| toggle(id.clone(), w, cx)),
                ),
        )
        .child(
            text::font(
                div().flex_1().min_w_0(),
                Family::Sans,
                Token::TextSm,
                Token::FontWeightRegular,
                cx,
            )
            .text_color(theme::color(
                cx,
                if is_done {
                    Token::MutedForeground
                } else {
                    Token::Foreground
                },
            ))
            .when(is_done, |el| el.line_through())
            .child(title_of(st)),
        )
    });
    div()
        .flex()
        .flex_col()
        .gap(sp(1.))
        .child(head)
        .child(div().flex().flex_col().children(rows))
        .into_any_element()
}
