//! Up next on the Focus screen (`focus-up-next.tsx` :39): "Up next · 4 · ~1h", then numbered
//! --row-h rows with a project line where the project changes; a row's ▶ and ✕ show on hover.
//! Apart from `focus_view.rs` to keep it under 32 KB.

use std::collections::HashSet;

use moduo_contracts::model::Task;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, Context, SharedString};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::IconButton;
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

use super::{FocusIntent, FocusView};

impl FocusView {
    /// Up next (`UpNext`): "Up next · 4 · ~1h", then numbered rows with a project line where the
    /// project changes; a row's ▶ and ✕ show on hover.
    pub(super) fn up_next(&self, rest: &[Task], cx: &mut Context<Self>) -> AnyElement {
        use moduo_tasks_core::focus::{up_next_lines, up_next_summary, UpNextLine};
        let s = self.snapshot.clone();
        let fg = theme::color(cx, Token::Foreground);
        let muted = theme::color(cx, Token::MutedForeground);
        let subtle = theme::color(cx, Token::SubtleForeground);
        if rest.is_empty() {
            return text::font(
                div().px(sp(1.)),
                Family::Sans,
                Token::TextSm,
                Token::FontWeightRegular,
                cx,
            )
            .text_color(muted)
            .child("Last one. Nothing else is lined up.")
            .into_any_element();
        }
        let summary = up_next_summary(rest);
        let head = text::font(
            findable(
                div()
                    .id("focus-up-next")
                    .aria_label(SharedString::from(format!("Up next {summary}"))),
            ),
            Family::Sans,
            Token::TextSm,
            Token::FontWeightRegular,
            cx,
        )
        .flex()
        .items_center()
        .gap(sp(1.))
        .min_h(theme::px(cx, Token::CtrlHSm))
        .px(sp(1.))
        .text_color(fg)
        .child(text::Label::new("Up next"))
        .child(
            text::tabular(div())
                .text_color(muted)
                .child(text::Label::new(summary)),
        );
        let hover = theme::color(cx, Token::StateHover);
        let mut seen: HashSet<String> = HashSet::new();
        let mut rows: Vec<AnyElement> = Vec::new();
        for (i, line) in up_next_lines(rest, None).into_iter().enumerate() {
            match line {
                UpNextLine::Divider { project_id, .. } => {
                    let id = if seen.insert(project_id.clone()) {
                        format!("focus-divider-{project_id}")
                    } else {
                        format!("focus-divider-{project_id}-{i}")
                    };
                    let name = crate::focus_card::project_name(&s, &project_id);
                    rows.push(
                        crate::focus_card::xs(
                            findable(
                                div()
                                    .id(SharedString::from(id))
                                    .aria_label(SharedString::from(name.clone())),
                            ),
                            cx,
                        )
                        .flex()
                        .items_center()
                        .gap(sp(2.))
                        .px(sp(1.5))
                        .pt(sp(2.))
                        .pb(sp(0.5))
                        .text_color(muted)
                        .child(crate::focus_card::dot(&s, &project_id, cx))
                        .child(div().flex_none().child(text::Label::new(name)))
                        .child(
                            div()
                                .flex_1()
                                .h(moduo_ui::gpui::px(1.)) // design-literal: h-px, the hairline rule
                                .bg(theme::color(cx, Token::Hairline)),
                        )
                        .into_any_element(),
                    );
                }
                UpNextLine::Task { task, number, .. } => {
                    rows.push(self.up_next_row(&task, number, hover, subtle, cx));
                }
                UpNextLine::Meeting { .. } => {}
            }
        }
        div()
            .flex()
            .flex_col()
            .gap(sp(1.))
            .child(head)
            .child(div().flex().flex_col().children(rows))
            .into_any_element()
    }

    #[allow(clippy::too_many_arguments)]
    fn up_next_row(
        &self,
        t: &Task,
        number: usize,
        hover: moduo_ui::gpui::Hsla,
        subtle: moduo_ui::gpui::Hsla,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let selected = self.selected.as_deref() == Some(t.id.as_str());
        let id = t.id.clone();
        let group = SharedString::from(format!("focus-next-group-{}", t.id));
        let files = self
            .snapshot
            .attachment_counts
            .get(&t.id)
            .copied()
            .unwrap_or(0);
        let est = moduo_tasks_core::estimate_of(t).filter(|e| *e > 0);
        let mut row = findable(
            div()
                .id(SharedString::from(format!("focus-next-{}", t.id)))
                .aria_label(SharedString::from(Self::title(t))),
        )
        .group(group.clone())
        .flex()
        .items_center()
        .gap(sp(2.))
        .min_h(theme::px(cx, Token::RowH))
        .px(sp(1.5))
        .rounded(theme::px(cx, Token::RadiusMd))
        .aria_selected(selected)
        .on_click(cx.listener(move |v, _, w, cx| {
            v.selected = Some(id.clone());
            v.focus_handle(cx).focus(w, cx);
            cx.notify();
        }))
        .child(
            crate::focus_card::xs(
                findable(
                    div()
                        .id(SharedString::from(format!("focus-next-{}-number", t.id)))
                        .aria_label(SharedString::from(number.to_string())),
                ),
                cx,
            )
            .flex_none()
            .w(sp(5.))
            .flex()
            .justify_end()
            .text_color(subtle)
            .child(text::tabular(div()).child(number.to_string())),
        )
        .child(
            text::font(
                div().flex_1().min_w_0().truncate(),
                Family::Sans,
                Token::TextSm,
                Token::FontWeightRegular,
                cx,
            )
            .text_color(theme::color(cx, Token::Foreground))
            .child(Self::title(t)),
        );
        row = if selected {
            moduo_ui::style::selected_row(row, cx)
        } else {
            row.hover(move |s| s.bg(hover))
        };
        if files > 0 {
            row = row.child(moduo_ui::primitives::MetaCount::new(
                IconName::Paperclip,
                i64::try_from(files).unwrap_or(0),
                if files == 1 { "file" } else { "files" },
            ));
        }
        if let Some(m) = est {
            row = row.child(
                crate::focus_card::xs(text::tabular(div()), cx)
                    .flex_none()
                    .text_color(theme::color(cx, Token::MutedForeground))
                    .child(format!("~{}", crate::words::format_duration(m))),
            );
        }
        if self.can_edit {
            let icon = |suffix: &str, name: IconName, label: &str, intent: FocusIntent| {
                let me = cx.entity().downgrade();
                IconButton::new(
                    SharedString::from(format!("focus-next-{}-{suffix}", t.id)),
                    name,
                    label.to_string(),
                )
                .size(moduo_ui::primitives::IconButtonSize::Sm)
                .on_click(move |w, cx| {
                    let intent = intent.clone();
                    me.update(cx, |v, cx| v.say(intent, w, cx)).ok();
                })
            };
            row = row.child(
                div()
                    .flex_none()
                    .flex()
                    .items_center()
                    .opacity(0.)
                    .group_hover(group, |s| s.opacity(1.))
                    .child(icon(
                        "promote",
                        IconName::Play,
                        "Focus on this",
                        FocusIntent::Promote { id: t.id.clone() },
                    ))
                    .child(icon(
                        "remove",
                        IconName::X,
                        "Remove from Focus",
                        FocusIntent::Remove { id: t.id.clone() },
                    )),
            );
        }
        row.into_any_element()
    }
}
