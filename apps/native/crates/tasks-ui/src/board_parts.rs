//! The Board's drawn parts (NV-13; `board-parts.tsx` :87-206, `task-card.tsx` :157-468,
//! `task-board-view.tsx` :1195-1370): a column's header (mark, name, count, "+" and its ⋯), the
//! folded column's small button, a card (status glyph, title, one meta line) and a lane's cell.
//! Apart from `board.rs` to keep it under 32 KB.
//!
//! The traps: a card is a plain element built from its facts (no entity), and every width comes from
//! `--board-col-w`, so the board never reflows.

use std::collections::HashMap;
use std::rc::Rc;

use moduo_contracts::model::Task;
use moduo_tasks_core::board::{BoardAdd, BoardColumn, BoardMark};
use moduo_tasks_core::GroupBy;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Context, SharedString};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::primitives::{
    AssigneeAvatar, AssigneeSize, AvatarHue, DropdownMenu, GroupHeader, IconButton, IconButtonSize,
    ItemCard, MenuItem, MenuModel, NavRowDot, PriorityIcon, StatusIcon,
};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

use super::TaskBoard;
use crate::facts::{FactsInput, Glyph, RowFacts};
use crate::words::DateKind;

/// What every card of a frame shares.
#[derive(Clone)]
pub(super) struct CardCtx {
    pub facts: Rc<HashMap<String, Rc<RowFacts>>>,
    pub cursor: Option<String>,
    /// Solo workspaces and My tasks leave the avatar out (D4-4).
    pub show_assignee: bool,
}

/// A priority key's bars ("high" 3 … "unset" 0).
fn priority_bars(key: &str) -> u8 {
    match key {
        "urgent" | "high" => 3,
        "medium" => 2,
        "low" => 1,
        _ => 0,
    }
}

/// What a column or lane leads with (`BoardMarkView`).
pub(super) fn mark_el(id: String, mark: &Option<BoardMark>, cx: &App) -> Option<AnyElement> {
    let muted = theme::color(cx, Token::MutedForeground);
    let el: AnyElement = match mark.as_ref()? {
        BoardMark::Status { category } => {
            let (glyph, _) = crate::row::status_glyph(Glyph::of(*category));
            StatusIcon::new(glyph).color(muted).into_any_element()
        }
        BoardMark::Dot { .. } => NavRowDot::new(AvatarHue::Gray).into_any_element(),
        BoardMark::Group { group_by, key } => match group_by {
            GroupBy::Priority => div()
                .text_color(muted)
                .child(PriorityIcon::new(priority_bars(key)))
                .into_any_element(),
            _ => return None,
        },
    };
    Some(
        findable(
            div()
                .id(SharedString::from(id.clone()))
                .aria_label(SharedString::from(id)),
        )
        .flex()
        .items_center()
        .child(el)
        .into_any_element(),
    )
}

/// Two letters for a folded column without a mark (`initials`).
fn initials(label: &str) -> String {
    let words: Vec<&str> = label.split_whitespace().collect();
    let s = match words.as_slice() {
        [a, b, ..] => format!(
            "{}{}",
            a.chars().next().unwrap_or(' '),
            b.chars().next().unwrap_or(' ')
        ),
        [a] => a.chars().take(2).collect(),
        [] => String::new(),
    };
    if s.is_empty() {
        "·".into()
    } else {
        s.to_uppercase()
    }
}

/// Quiet small words (`text-xs text-muted-foreground`).
fn small(
    el: impl IntoElement + Styled + ParentElement,
    cx: &App,
) -> impl IntoElement + Styled + ParentElement {
    text::font(
        el,
        Family::Sans,
        Token::TextXs,
        Token::FontWeightRegular,
        cx,
    )
    .text_color(theme::color(cx, Token::MutedForeground))
}

/// One card from its facts (`TaskCard` / `CardBody`).
pub(super) fn card_el(t: &Task, ctx: &CardCtx, cx: &App) -> ItemCard {
    let id = format!("card-{}", t.id);
    let title = if t.title.is_empty() {
        "Untitled".to_string()
    } else {
        t.title.clone()
    };
    let mut card = ItemCard::new(SharedString::from(id.clone()), title)
        .selected(ctx.cursor.as_deref() == Some(t.id.as_str()))
        .done(t.category().is_closed());
    let blocked = ctx.facts.get(&t.id).is_some_and(|f| f.blocked && !f.done);
    card = card.quiet_title(blocked);
    let Some(f) = ctx.facts.get(&t.id) else {
        return card;
    };
    let (glyph, tone) = crate::row::status_glyph(f.glyph);
    card = card.lead(
        format!("{id}-glyph"),
        f.status_name.clone(),
        StatusIcon::new(glyph).color(theme::color(cx, tone)),
    );
    let muted = theme::color(cx, Token::MutedForeground);
    let mut meta: Vec<AnyElement> = Vec::new();
    if f.priority > 0 {
        meta.push(
            // `size-icon-sm` (`PriorityMark`).
            div()
                .flex_none()
                .w(theme::px(cx, Token::IconSm))
                .flex()
                .items_center()
                .text_color(muted)
                .child(PriorityIcon::new(f.priority))
                .into_any_element(),
        );
    }
    if let Some(d) = &f.date {
        let tone = if d.drifted {
            Token::Foreground
        } else {
            Token::MutedForeground
        };
        meta.push(
            findable(
                div()
                    .id(SharedString::from(format!("{id}-date")))
                    .aria_label(SharedString::from(d.description.clone())),
            )
            .flex_none()
            .flex()
            .items_center()
            .gap(sp(1.))
            // `DateCell` is a button with `px-1`.
            .px(sp(1.))
            .text_color(theme::color(cx, tone))
            .when(d.kind == DateKind::Scheduled, |el| {
                el.child(Icon::new(IconName::Clock).size(IconSize::Xs))
            })
            .child(text::tabular(div()).child(text::Label::new(d.label.clone())))
            .into_any_element(),
        );
    }
    if let Some(counts) = crate::row::details(f, &id, false, cx) {
        meta.push(counts);
    }
    let mut end: Vec<AnyElement> = Vec::new();
    if f.queued && !f.done {
        end.push(
            findable(
                div()
                    .id(SharedString::from(format!("{id}-queue")))
                    .aria_label("In your Focus"),
            )
            .flex()
            .items_center()
            .text_color(theme::color(cx, Token::Primary))
            .child(Icon::new(IconName::ListChecks).size(IconSize::Sm))
            .into_any_element(),
        );
    }
    if let Some((uid, name)) = f.assignee.as_ref().filter(|_| ctx.show_assignee) {
        let avatar = AssigneeAvatar::new(format!("{id}-face")).size(AssigneeSize::Icon);
        let (avatar, label) = if name.is_empty() {
            (avatar.unknown(), "Assignee".to_string())
        } else {
            (
                avatar.person(uid.clone(), name.clone(), None),
                format!("Assignee: {name}"),
            )
        };
        end.push(
            findable(
                div()
                    .id(SharedString::from(format!("{id}-assignee")))
                    .aria_label(SharedString::from(label)),
            )
            .flex()
            .items_center()
            .child(avatar)
            .into_any_element(),
        );
    }
    if !end.is_empty() {
        meta.push(
            div()
                .ml_auto()
                .flex_none()
                .flex()
                .items_center()
                .gap(sp(1.5))
                .children(end)
                .into_any_element(),
        );
    }
    if !meta.is_empty() {
        card = card.meta(
            div()
                .flex_1()
                .min_w_0()
                .flex()
                .flex_wrap()
                .items_center()
                .gap_x(sp(2.5))
                .gap_y(sp(1.))
                .children(meta),
        );
    }
    card
}

impl TaskBoard {
    /// The cards above each lane, down its tallest cell, by lane key: a lane's cards carry on the
    /// drift of the lanes above (`drift_fix` counts a card by its place in the column, NV-20).
    pub(super) fn lane_offsets(&self, columns: &[BoardColumn], by: &str) -> HashMap<String, usize> {
        let mut above = 0usize;
        let mut out = HashMap::new();
        for lane in self.lane_list.iter() {
            out.insert(lane.key.clone(), above);
            let key = format!("lane:{by}:{}", lane.key);
            if self.folds.get(&key).copied().unwrap_or(false) {
                continue;
            }
            let ids: std::collections::HashSet<&str> =
                lane.tasks.iter().map(|t| t.id.as_str()).collect();
            let tallest = columns.iter().filter(|c| !self.folded(c)).map(|c| {
                let n = c
                    .tasks
                    .iter()
                    .filter(|t| ids.contains(t.id.as_str()))
                    .count();
                let cell = format!("lane-{}-col-{}", lane.key, c.key);
                if self.more.contains(&cell) {
                    n
                } else {
                    n.min(super::LANE_CELL_CARDS)
                }
            });
            above += tallest.max().unwrap_or(0);
        }
        out
    }

    /// Every listed card's facts, kept per task while its inputs hold (as the List does).
    pub(super) fn build_facts(&mut self, tasks: &[Task]) {
        let s = self.snapshot.clone();
        let data = crate::list::data_of(&self.selectors, &s);
        let mut out: HashMap<String, Rc<RowFacts>> = HashMap::with_capacity(tasks.len());
        let mut next = HashMap::with_capacity(tasks.len());
        let inbox_id = data.inbox.as_ref().as_ref().map(|b| b.id.clone());
        let spans = matches!(self.place.as_str(), "all" | "mine" | "upcoming" | "today");
        let projects: HashMap<&str, &str> = data
            .all_buckets
            .iter()
            .map(|b| (b.id.as_str(), b.name.as_str()))
            .collect();
        for task in tasks {
            let is_inbox = inbox_id.as_deref() == Some(task.bucket_id.as_str());
            let tags: Vec<String> = s
                .tag_links
                .iter()
                .filter(|l| l.entity_type == "task" && l.entity_id == task.id)
                .filter_map(|l| {
                    s.tags
                        .iter()
                        .find(|t| t.id == l.tag_id && t.deleted_at.is_none())
                })
                .map(|t| t.name.clone())
                .collect();
            let input = FactsInput {
                task_key: None,
                project: if !spans {
                    None
                } else if is_inbox {
                    Some("Inbox".to_string())
                } else {
                    projects.get(task.bucket_id.as_str()).map(|p| p.to_string())
                },
                status_name: task
                    .status_id
                    .as_ref()
                    .and_then(|id| data.status_by_id.get(id))
                    .map(|st| st.name.clone()),
                progress: data
                    .subtask_progress_by_task
                    .get(&task.id)
                    .map(|p| (p.done, p.total)),
                comments: s.comment_counts.get(&task.id).copied().unwrap_or(0),
                attachments: s.attachment_counts.get(&task.id).copied().unwrap_or(0),
                blocked: data.blocked_ids.contains(&task.id),
                agent: None,
                tags,
                waiting: s.waiting.iter().any(|w| w.task_id == task.id),
                queued: data.queued_task_ids.contains(&task.id),
                source: None,
                assignee: task
                    .assignee_id
                    .as_ref()
                    .map(|id| (id.clone(), self.people.get(id).cloned().unwrap_or_default())),
                inbox: is_inbox,
                when: None,
            };
            let facts = match self.kept.remove(&task.id) {
                Some((k, i, f)) if k == *task && i == input => (k, i, f),
                _ => {
                    let f = Rc::new(crate::facts::row_facts(task, &input, &self.clock));
                    (task.clone(), input, f)
                }
            };
            out.insert(task.id.clone(), facts.2.clone());
            next.insert(task.id.clone(), facts);
        }
        self.kept = next;
        self.facts = Rc::new(out);
    }

    pub(super) fn card_ctx(&self) -> CardCtx {
        CardCtx {
            facts: self.facts.clone(),
            cursor: self.cursor.clone(),
            show_assignee: self.people.len() > 1 && self.place != "mine",
        }
    }

    /// A column's header (`BoardColumnHeader`): mark · name · count · "+" (always) · ⋯ (on hover).
    pub(super) fn header(&self, c: &BoardColumn, cx: &mut Context<Self>) -> AnyElement {
        let key = c.key.clone();
        let mut h = GroupHeader::new(format!("col-{}", c.key), c.label.clone());
        if !c.tasks.is_empty() {
            h = h.count(c.tasks.len().to_string());
        }
        if let Some(m) = mark_el(format!("col-{}-mark", c.key), &c.mark, cx) {
            h = h.leading(m);
        }
        let me = cx.entity().downgrade();
        let more = IconButton::new(
            SharedString::from(format!("col-{}-more", c.key)),
            IconName::MoreHorizontal,
            format!("{} options", c.label),
        )
        .size(IconButtonSize::Sm);
        h = h.actions(DropdownMenu::new(
            format!("col-{}-menu", c.key),
            more,
            move |_, _| {
                let (me, key) = (me.clone(), key.clone());
                MenuModel::new(vec![MenuItem::action("board-fold", "Fold").on_select(
                    move |w, cx| {
                        me.update(cx, |b, cx| b.toggle_fold(key.clone(), w, cx))
                            .ok();
                    },
                )])
            },
        ));
        if !matches!(c.add, BoardAdd::None) {
            let disabled = matches!(c.add, BoardAdd::Disabled { .. });
            let on = self.on_add.clone();
            h = h.persistent_actions(
                div().when(disabled, |el| el.opacity(0.5)).child(
                    IconButton::new(
                        SharedString::from(format!("col-{}-add", c.key)),
                        IconName::Plus,
                        format!("Add a task to {}", c.label),
                    )
                    .size(IconButtonSize::Sm)
                    .on_click(move |w, cx| {
                        if let (false, Some(on)) = (disabled, &on) {
                            on(w, cx);
                        }
                    }),
                ),
            );
        }
        h.into_any_element()
    }

    /// A folded column (`FoldedColumn`, 53b): a 32 px button of mark, count and chevron.
    pub(super) fn folded_column(&self, c: &BoardColumn, cx: &mut Context<Self>) -> AnyElement {
        let key = c.key.clone();
        let n = c.tasks.len();
        let label = format!(
            "{}, {n} {}, unfold",
            c.label,
            if n == 1 { "task" } else { "tasks" }
        );
        let lead = mark_el(format!("col-{}-mark", c.key), &c.mark, cx).unwrap_or_else(|| {
            text::font(
                div(),
                Family::Sans,
                Token::Text2xs,
                Token::FontWeightMedium,
                cx,
            )
            .text_color(theme::color(cx, Token::MutedForeground))
            .child(initials(&c.label))
            .into_any_element()
        });
        let hover = theme::color(cx, Token::StateHover);
        findable(
            div()
                .id(SharedString::from(format!("col-{}-toggle", c.key)))
                .aria_label(SharedString::from(label)),
        )
        .flex_none()
        .w(sp(8.))
        .flex()
        .flex_col()
        .items_center()
        .gap(sp(1.5))
        .self_start()
        .py(sp(2.))
        .rounded(theme::px(cx, Token::RadiusMd))
        .shadow(vec![moduo_ui::style::inset_ring(theme::color(
            cx,
            Token::Hairline,
        ))])
        .cursor_pointer()
        .hover(move |s| s.bg(hover))
        .on_click(cx.listener(move |b, _, w, cx| b.toggle_fold(key.clone(), w, cx)))
        .child(lead)
        .child(small(text::tabular(div()), cx).child(n.to_string()))
        .child(
            div()
                .text_color(theme::color(cx, Token::SubtleForeground))
                .child(Icon::new(IconName::ChevronRight).size(IconSize::Xs)),
        )
        .into_any_element()
    }

    /// "Drop tasks here", or "Empty" where nothing can land (`EmptyState size="inline"`).
    pub(super) fn empty_cell(&self, c: &BoardColumn) -> AnyElement {
        let words = if self.can_edit && c.target.is_some() {
            "Drop tasks here"
        } else {
            "Empty"
        };
        moduo_ui::primitives::EmptyState::new(words)
            .size(moduo_ui::primitives::EmptySize::Inline)
            .into_any_element()
    }
}

/// GPUI rounds a text line to a whole pixel (a card title's 18.89 to 19), so a column of one-line
/// cards drifts a device pixel lower every few cards against the web. The margin to pull card `i`
/// back by: the cumulative excess floored to a device pixel (the web's cards measured against this), less what the cards above already took,
/// so the error never passes half a device pixel (a lone margin under one device pixel would be
/// rounded away before layout).
pub(super) fn drift_fix(i: usize, scale: f32, cx: &App) -> moduo_ui::gpui::Pixels {
    let line = f32::from(text::snug_line(Token::TextBase, cx));
    let excess = (line.round() - line) * scale;
    let took = |n: usize| (excess * n as f32).floor();
    moduo_ui::gpui::px(-(took(i + 1) - took(i)) / scale) // design-literal: device pixels derived from the title token
}
