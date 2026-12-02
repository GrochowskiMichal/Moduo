//! The pane's description (`task-description.tsx`, NT-25): about eight lines, then "Show more · 2
//! tasks · 1 note" counting the references hidden below the fold, "Show less" at the end; a short
//! one offers neither. Editing shows the Markdown source in a text box (a deliberate difference
//! until the rich editor exists).
//!
//! The trap: never re-serialise. What is saved is exactly what the person typed, and an untouched
//! description saves nothing.

use moduo_contracts::model::Task;
use moduo_tasks_core::description::{description_tokens, hidden_counts, DescriptionToken};
use moduo_tasks_store::store::Snapshot;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, SharedString};
use moduo_ui::space::sp;
use moduo_ui::theme;

/// A press handler (the description opens its editor on one).
pub type OnPress = Box<dyn Fn(&mut moduo_ui::gpui::Window, &mut App)>;

/// Lines shown before the fold.
pub const FOLD_LINES: usize = 8;

fn chip(label: String, cx: &App) -> AnyElement {
    div()
        .px(sp(1.))
        .rounded(theme::px(cx, Token::RadiusSm))
        .bg(theme::color(cx, Token::Muted))
        .child(label)
        .into_any_element()
}

/// One block's words, each reference as a chip with the item's title, marks read as React
/// shows them (`rich_text`).
fn words_of(
    text: &str,
    s: &Snapshot,
    n: &mut crate::rich_text::Counters,
    cx: &App,
) -> moduo_ui::gpui::Div {
    use crate::rich_text::{flow, inline, inline_row};
    let mut row = flow();
    for t in description_tokens(text) {
        row = match t {
            DescriptionToken::Text(w) => inline_row(row, &inline(&w), "detail-description", n, cx),
            DescriptionToken::Link {
                in_code: true, raw, ..
            } => row.child(raw),
            DescriptionToken::Link {
                label, kind, id, ..
            } => {
                let shown = match kind.as_str() {
                    "task" => s
                        .tasks
                        .iter()
                        .find(|x| x.id == id)
                        .map(|x| x.title.clone())
                        .unwrap_or(label),
                    _ => label,
                };
                row.child(chip(shown, cx))
            }
        };
    }
    row
}

/// The text a block reads as (its marks gone), for its label.
fn plain(text: &str) -> String {
    crate::rich_text::inline(text)
        .iter()
        .map(|p| p.plain().to_string())
        .collect()
}

/// The lines as blocks (`entity-text-editor.tsx` THEME, `description-prose.css`): paragraphs 8 px
/// apart, a list's items 2 px apart with a subtle dot or number in their gutter, code on the muted
/// fill; each findable by its kind.
pub(crate) fn blocks_view(lines: &[&str], s: &Snapshot, cx: &App) -> Vec<AnyElement> {
    use crate::rich_text::{blocks, code_block, Block, Counters};
    let subtle = theme::color(cx, Token::SubtleForeground);
    let mut n = Counters::default();
    let (mut para, mut item, mut code) = (0, 0, 0);
    let mut out: Vec<AnyElement> = Vec::new();
    // The list being built, and whether it is numbered.
    let mut list: Option<(Vec<AnyElement>, bool)> = None;
    let flush = |items: Vec<AnyElement>| div().flex().flex_col().gap(sp(0.5)).children(items);
    let all = blocks(lines);
    let count = all.len();
    for (i, b) in all.into_iter().enumerate() {
        let last = i + 1 == count;
        let numbered = matches!(&b, Block::Item(m, _) if m != "•");
        // An item inside an item: 14 px further in (the parent item's own padding).
        let nested = matches!(b, Block::SubItem(..));
        let in_list =
            matches!(b, Block::Item(..)) || (matches!(b, Block::SubItem(..)) && list.is_some());
        if !in_list
            || (matches!(b, Block::Item(..)) && list.as_ref().is_some_and(|(_, k)| *k != numbered))
        {
            if let Some((l, _)) = list.take() {
                out.push(flush(l).mb(sp(2.)).into_any_element());
            }
        }
        match b {
            Block::Para(t) => {
                let id = format!("detail-description-para-{para}");
                para += 1;
                out.push(
                    findable(
                        div()
                            .id(SharedString::from(id))
                            .aria_label(SharedString::from(plain(&t))),
                    )
                    .when(!last, |el| el.mb(sp(2.)))
                    .child(words_of(&t, s, &mut n, cx))
                    .into_any_element(),
                );
            }
            Block::Item(marker, t) | Block::SubItem(marker, t) => {
                let id = format!("detail-description-item-{item}");
                item += 1;
                let numbered = marker != "•";
                let (l, _) = list.get_or_insert_with(|| (Vec::new(), numbered));
                let gutter = if numbered {
                    // An outside marker (`list-style: decimal outside`): right-aligned in the
                    // 20 px gutter, a few px clear of the text.
                    div()
                        .absolute()
                        .left_0()
                        .top_0()
                        .w(sp(5.))
                        .pr(sp(1.25))
                        .flex()
                        .justify_end()
                        .text_color(subtle)
                        .child(marker)
                } else {
                    div()
                        .absolute()
                        .left(sp(0.75))
                        // 0.7em down, as the dot sits on the first line.
                        .top(theme::px(cx, Token::TextBase) * 0.7) // design-literal: top 0.7em
                        .size(sp(1.))
                        .rounded_full()
                        .bg(subtle)
                };
                let row = findable(
                    div()
                        .id(SharedString::from(id))
                        .aria_label(SharedString::from(plain(&t))),
                )
                .relative()
                .when(nested, |el| el.ml(sp(3.5)))
                .pl(if numbered { sp(5.) } else { sp(3.5) })
                .child(gutter)
                .child(words_of(&t, s, &mut n, cx));
                l.push(row.into_any_element());
            }
            Block::Quote(t) => {
                // `quote`: a 2 px border-colour rule, 12 px in, muted (`entity-text-editor.tsx`).
                out.push(
                    div()
                        .when(!last, |el| el.mb(sp(2.)))
                        .border_l(sp(0.5))
                        .border_color(theme::color(cx, Token::Border))
                        .pl(sp(3.))
                        .text_color(theme::color(cx, Token::MutedForeground))
                        .child(words_of(&t, s, &mut n, cx))
                        .into_any_element(),
                );
            }
            Block::Code(t) => {
                let id = format!("detail-description-codeblock-{code}");
                code += 1;
                out.push(
                    div()
                        .when(!last, |el| el.mb(sp(2.)))
                        .child(code_block(id, &t, cx))
                        .into_any_element(),
                );
            }
        }
    }
    if let Some((l, _)) = list.take() {
        out.push(flush(l).into_any_element());
    }
    out
}

/// The folded or whole description, with its Show more / Show less line.
pub fn description_view(
    t: &Task,
    s: &Snapshot,
    expanded: bool,
    foldable: bool,
    on_toggle: impl Fn(&mut moduo_ui::gpui::Window, &mut App) + 'static,
    on_edit: Option<OnPress>,
    cx: &App,
) -> AnyElement {
    let lines: Vec<&str> = t.description.split('\n').collect();
    let folds = foldable && lines.len() > FOLD_LINES;
    let folded = folds && !expanded;
    let muted = theme::color(cx, Token::MutedForeground);
    let empty = t.description.trim().is_empty();
    // The editor's text at rest: base size and its own leading (`text-base` wins over
    // `leading-relaxed` in the class merge), the foreground at 85 %, inside the soft surface's
    // padding (`entity-text-editor.tsx`).
    let mut body = moduo_ui::text::font(
        findable(
            div()
                .id("detail-description")
                .aria_label(SharedString::from(t.description.clone())),
        ),
        moduo_ui::text::Family::Sans,
        Token::TextBase,
        Token::FontWeightRegular,
        cx,
    )
    .w_full()
    .flex()
    .flex_col()
    .px(sp(2.))
    .py(sp(1.))
    .rounded(theme::px(cx, Token::RadiusMd))
    .text_color(if empty {
        theme::color(cx, Token::MutedForeground)
    } else {
        theme::color(cx, Token::Foreground).opacity(0.85) // design-literal: text-foreground/85
    });
    if empty {
        body = body.child(div().truncate().child("Add a description…  @ or / to link"));
    } else {
        // About eight and a half lines show folded (`max-h-[8.5lh]`), counted in lines of the
        // text's own leading.
        let lh = theme::px(cx, Token::TextBase)
            * moduo_ui::text::companion_leading(Token::TextBase, theme::tokens(cx));
        // The box holds the soft surface's padding too, as the web measures it; folded, its lower
        // 40 % fades into the panel (`mask-b-from-60%`).
        let card = theme::color(cx, Token::Card);
        let mut clear = card;
        clear.a = 0.;
        body = body
            .relative()
            .when(folded, |el| el.max_h(lh * 8.5).overflow_hidden()) // design-literal: 8.5lh
            .children(blocks_view(&lines, s, cx))
            .when(folded, |el| {
                el.child(
                    div()
                        .absolute()
                        .left_0()
                        .right_0()
                        .bottom_0()
                        .h(lh * 8.5 * 0.4) // design-literal: the mask's lower 40 %
                        .bg(moduo_ui::gpui::linear_gradient(
                            180.,
                            moduo_ui::gpui::linear_color_stop(clear, 0.),
                            moduo_ui::gpui::linear_color_stop(card, 1.),
                        )),
                )
            });
    }
    let body = match on_edit {
        Some(f) => body.on_click(move |_, w, cx| f(w, cx)).into_any_element(),
        None => body.into_any_element(),
    };
    let toggle = folds.then(|| {
        let (id, label) = if expanded {
            ("detail-description-less", "Show less".to_string())
        } else {
            let hidden: Vec<String> = description_tokens(&lines[FOLD_LINES..].join("\n"))
                .into_iter()
                .filter_map(|tk| match tk {
                    DescriptionToken::Link {
                        kind,
                        in_code: false,
                        ..
                    } if kind != "date" => Some(kind),
                    _ => None,
                })
                .collect();
            let counts = hidden_counts(&hidden);
            let label = if counts.is_empty() {
                "Show more".to_string()
            } else {
                format!("Show more · {counts}")
            };
            ("detail-description-more", label)
        };
        moduo_ui::text::font(
            findable(div().id(id).aria_label(SharedString::from(label.clone()))),
            moduo_ui::text::Family::Sans,
            Token::TextXs,
            Token::FontWeightRegular,
            cx,
        )
        .flex()
        .items_center()
        .h(theme::px(cx, Token::CtrlHSm))
        .ml(-sp(0.5))
        .px(sp(2.5))
        .rounded(theme::px(cx, Token::RadiusMd))
        .text_color(muted)
        .child(label)
        .on_click(move |_, w, cx| on_toggle(w, cx))
    });
    // The soft surface pads 4 px above and below; the text stays where the title puts it.
    div()
        .my(-sp(1.))
        .flex()
        .flex_col()
        .items_start()
        .child(body)
        .children(toggle)
        .into_any_element()
}
