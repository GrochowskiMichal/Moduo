//! The List's lines that aren't task rows (`task-list-parts.tsx` :78-260, `task-meta.tsx`
//! `CompletedLine`): a group's header with its mark and "+", the gap that ends a group, the
//! "Backlog · n" line, a project's "+ Add section" and the one "N completed · Show" at the end.
//! Apart from the host in `list.rs` to keep it under 32 KB.

use std::collections::HashMap;
use std::rc::Rc;

use moduo_contracts::model::ProjectStatus;
use moduo_tasks_core::statuses::status_group_of;
use moduo_tasks_core::GroupBy;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, SharedString, WeakEntity};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::primitives::{
    AvatarHue, GroupHeader, IconButton, IconButtonSize, NavRowDot, StatusIcon,
};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

use super::TaskList;
use crate::facts::Glyph;
use crate::layout::Item;
use crate::states;

/// What the lines read from the list, once per frame.
pub(super) struct LinesCtx {
    pub this: WeakEntity<TaskList>,
    pub rects: super::Rects,
    pub by: GroupBy,
    pub statuses: Vec<ProjectStatus>,
    pub hues: Rc<HashMap<String, AvatarHue>>,
    pub can_edit: bool,
    /// A group's quiet line after its name (Upcoming's days); such a group shows no count.
    pub subs: Rc<HashMap<String, String>>,
    /// Upcoming: Earlier and Later take no new task, Earlier offers "Move all…".
    pub upcoming: bool,
}

fn mark(key: &str, ctx: &LinesCtx, cx: &App) -> Option<AnyElement> {
    match ctx.by {
        GroupBy::Status => {
            let cat = status_group_of(key, &ctx.statuses)?.category;
            let (glyph, _) = crate::row::status_glyph(Glyph::of(cat));
            Some(
                findable(div().id(SharedString::from(format!("group-{key}-mark"))))
                    .flex()
                    .child(StatusIcon::new(glyph).color(theme::color(cx, Token::MutedForeground)))
                    .into_any_element(),
            )
        }
        GroupBy::Bucket => ctx
            .hues
            .get(key)
            .map(|h| NavRowDot::new(*h).into_any_element()),
        _ => None,
    }
}

/// A quiet line in the cells' face (`min-h-(--row-h-sm) px-2.5 text-xs text-muted-foreground`).
fn quiet_line(id: String, cx: &App) -> moduo_ui::gpui::Stateful<moduo_ui::gpui::Div> {
    text::font(
        div()
            .id(SharedString::from(format!("{id}-line")))
            .flex()
            .items_center()
            .gap(sp(2.))
            .min_h(theme::px(cx, Token::RowHSm))
            .px(sp(2.5)),
        Family::Sans,
        Token::TextXs,
        Token::FontWeightRegular,
        cx,
    )
    .text_color(theme::color(cx, Token::MutedForeground))
}

/// The line for an item that isn't a task row; None for a task.
pub(super) fn line(item: &Item, ctx: &LinesCtx, cx: &App) -> Option<AnyElement> {
    match item {
        Item::Task { .. } => None,
        Item::Header {
            key,
            label,
            count,
            folded,
        } => {
            let (k, this) = (key.to_string(), ctx.this.clone());
            let measured = TaskList::measure(&ctx.rects, format!("h:{key}").into());
            let mut header = GroupHeader::new(format!("group-{key}"), label.clone())
                .collapsed(*folded)
                .on_toggle(move |w, cx| {
                    let key = k.clone();
                    this.update(cx, |l, cx| l.toggle_fold(key, w, cx)).ok();
                });
            // Upcoming's day line carries its own count; All's area line sits before the count.
            header = match ctx.subs.get(key.as_ref()) {
                Some(sub) if ctx.upcoming => header.subtitle(sub.clone()),
                Some(sub) => header.subtitle(sub.clone()).count(count.to_string()),
                None => header.count(count.to_string()),
            };
            if let Some(m) = mark(key, ctx, cx) {
                header = header.leading(m);
            }
            // Upcoming's "+" adds only in its days (U10's note); Earlier moves all instead.
            let dayless = ctx.upcoming && matches!(key.as_ref(), "earlier" | "later");
            if ctx.can_edit && ctx.upcoming && key.as_ref() == "earlier" {
                header = header.persistent_actions(super::move_all_impl::move_all(
                    ctx.this.clone(),
                    *count,
                    cx,
                ));
            } else if ctx.can_edit && !dayless {
                let this = ctx.this.clone();
                header = header.persistent_actions(
                    IconButton::new(
                        SharedString::from(format!("group-{key}-add")),
                        IconName::Plus,
                        format!("Add a task to {label}"),
                    )
                    .size(IconButtonSize::Sm)
                    .on_click(move |w, cx| {
                        this.update(cx, |l, cx| l.open_capture(w, cx)).ok();
                    }),
                );
            }
            Some(
                div()
                    .relative()
                    .child(header)
                    .child(measured)
                    .into_any_element(),
            )
        }
        Item::Backlog { key, count, shown } => {
            let (key, this) = (key.to_string(), ctx.this.clone());
            let id = key.clone();
            Some(states::backlog_line(
                &id,
                *count,
                *shown,
                cx,
                move |_, cx| {
                    let key = key.clone();
                    this.update(cx, |l, cx| l.toggle_backlog(key, cx)).ok();
                },
            ))
        }
        Item::End { .. } => Some(div().h(sp(1.)).into_any_element()),
        Item::AddSection => {
            let this = ctx.this.clone();
            Some(
                quiet_line("list-add-section".into(), cx)
                    .child(
                        findable(
                            div()
                                .id("list-add-section")
                                .aria_label(SharedString::from("Add section")),
                        )
                        .flex()
                        .items_center()
                        .gap(sp(1.5))
                        .hover(|s| s.text_color(theme::color(cx, Token::Foreground)))
                        .on_click(move |_, w, cx| {
                            this.update(cx, |l, cx| l.add_section(w, cx)).ok();
                        })
                        .child(Icon::new(IconName::Plus).size(IconSize::Xs))
                        .child("Add section"),
                    )
                    .into_any_element(),
            )
        }
        Item::Completed { count, shown } => {
            let this = ctx.this.clone();
            let words = format!("{count} completed");
            let verb = if *shown { "hide" } else { "show" };
            Some(
                quiet_line("list-completed".into(), cx)
                    .child(Icon::new(IconName::ListChecks).size(IconSize::Xs))
                    .child(
                        findable(
                            div()
                                .id("list-completed")
                                .aria_label(SharedString::from(format!("{words}, {verb}"))),
                        )
                        .hover(|s| s.text_color(theme::color(cx, Token::Foreground)))
                        .on_click(move |_, _, cx| {
                            this.update(cx, |l, cx| l.toggle_done_shown(cx)).ok();
                        })
                        .child(text::tabular(div()).child(format!(
                            "{words} · {}",
                            if *shown { "Hide" } else { "Show" }
                        ))),
                    )
                    .into_any_element(),
            )
        }
    }
}
