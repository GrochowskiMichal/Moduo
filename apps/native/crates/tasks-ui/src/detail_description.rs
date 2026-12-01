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

/// One line of the description: its words, and each reference as a chip with the item's title.
fn line(text: &str, s: &Snapshot, cx: &App) -> AnyElement {
    let mut row = div()
        .flex()
        .flex_wrap()
        .items_center()
        .gap(sp(0.5))
        .min_h(sp(5.));
    for t in description_tokens(text) {
        row = match t {
            DescriptionToken::Text(w) => row.child(w),
            DescriptionToken::Link {
                label,
                in_code: true,
                raw,
                ..
            } => {
                let _ = label;
                row.child(raw)
            }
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
    row.into_any_element()
}

/// The folded or whole description, with its Show more / Show less line.
pub fn description_view(
    t: &Task,
    s: &Snapshot,
    expanded: bool,
    on_toggle: impl Fn(&mut moduo_ui::gpui::Window, &mut App) + 'static,
    on_edit: Option<OnPress>,
    cx: &App,
) -> AnyElement {
    let lines: Vec<&str> = t.description.split('\n').collect();
    let folds = lines.len() > FOLD_LINES;
    let shown = if folds && !expanded {
        &lines[..FOLD_LINES]
    } else {
        &lines[..]
    };
    let muted = theme::color(cx, Token::MutedForeground);
    let empty = t.description.trim().is_empty();
    let mut body = findable(
        div()
            .id("detail-description")
            .aria_label(SharedString::from(t.description.clone())),
    )
    .flex()
    .flex_col()
    .text_color(theme::color(
        cx,
        if empty {
            Token::MutedForeground
        } else {
            Token::Foreground
        },
    ));
    if empty {
        body = body.child("Add a description");
    } else {
        for l in shown {
            body = body.child(line(l, s, cx));
        }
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
        findable(div().id(id).aria_label(SharedString::from(label.clone())))
            .text_color(muted)
            .child(label)
            .on_click(move |_, w, cx| on_toggle(w, cx))
    });
    div()
        .flex()
        .flex_col()
        .gap(sp(1.))
        .child(body)
        .children(toggle)
        .into_any_element()
}
