//! The task row (`task-row.tsx` :307-620, its cells in `task-row-cells.tsx` and `task-meta.tsx`):
//! [expand gutter] status glyph · title · source · project … agent mark and counts ……… priority ·
//! date · avatar · Focus mark. The trap: GPUI redraws the whole list entity, so a row is a plain
//! element built from its facts and the list's columns, with no entity, state or store of its own;
//! the title is the one track that gives way when narrow.

use std::rc::Rc;

use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, px, AnyElement, App, MouseButton, SharedString, Window};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::primitives::{
    AssigneeAvatar, AssigneeSize, AvatarHue, PriorityIcon, Row, StatusGlyph, StatusIcon,
};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

use crate::columns::RowColumns;
use crate::facts::{Glyph, RowFacts};
use crate::words::DateKind;

/// A press on one of the row's own controls, given the task id.
pub type OnRowPress = Rc<dyn Fn(String, &mut Window, &mut App)>;

/// What the list hands every row besides its facts and columns.
#[derive(Clone, Default)]
pub struct RowCtx {
    /// The scope nests subtasks: every top-level row keeps the chevron's gutter.
    pub expand_slot: bool,
    /// The date column's width in px (its widest label, `--tl-col-date`).
    pub date_px: f32,
    pub can_edit: bool,
    pub on_expand: Option<OnRowPress>,
    pub on_queue: Option<OnRowPress>,
    /// The cursor's and the multi-selection's rows: the Focus mark shows on them as on hover.
    pub selected: Rc<std::collections::HashSet<SharedString>>,
    /// The row under the pointer: its Focus mark shows (drawn only where it can be seen, so a
    /// long list paints no hidden glyph per row).
    pub hovered: Option<SharedString>,
    /// A right press on a row's glyph: its status picker (`StatusGlyph`'s onContextMenu).
    pub on_status_menu: Option<OnRowPress>,
    /// A press on a row's date: its date panel (`DateCell`).
    pub on_date: Option<OnRowPress>,
    /// The open picker's row and what to wrap (the glyph or the date cell) so it hangs from it.
    pub anchor: Option<(SharedString, AnchorSlot, PickerAnchor)>,
}

/// Where a row's picker hangs from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AnchorSlot {
    Glyph,
    Date,
}

/// Wraps the slot's element in the picker's surface (its trigger).
pub type PickerAnchor = Rc<dyn Fn(AnyElement) -> AnyElement>;

/// The row's element id: `task-<id>`, its parts `task-<id>-title`, `task-<id>-glyph`.
pub fn row_id(task_id: &str) -> SharedString {
    format!("task-{task_id}").into()
}

/// A category's glyph and its tone (`glyphTone`: Done's check the accent's, Backlog and Won't do
/// the quietest).
pub fn status_glyph(glyph: Glyph) -> (StatusGlyph, Token) {
    match glyph {
        Glyph::Backlog => (StatusGlyph::Backlog, Token::SubtleForeground),
        Glyph::Todo => (StatusGlyph::Todo, Token::MutedForeground),
        Glyph::InProgress => (StatusGlyph::InProgress, Token::MutedForeground),
        Glyph::Done => (StatusGlyph::Done, Token::Primary),
        Glyph::WontDo => (StatusGlyph::WontDo, Token::SubtleForeground),
    }
}

fn named(
    id: String,
    label: String,
) -> impl IntoElement + Styled + ParentElement + StatefulInteractiveElement {
    findable(
        div()
            .id(SharedString::from(id))
            .aria_label(SharedString::from(label)),
    )
}

/// One quiet mark: an icon and, when it counts, its number (`MetaCount`).
fn count(
    id: String,
    label: String,
    icon: IconName,
    value: Option<String>,
    cx: &App,
) -> (AnyElement, Option<f32>) {
    // Its exact width (icon, gap-0.5, the figures), once the figures' label has been laid out.
    let icon_px = f32::from(theme::px(cx, Token::IconXs));
    let font_px = f32::from(theme::px(cx, Token::TextXs));
    let exact = match &value {
        Some(v) => {
            moduo_ui::measured::width(v, font_px, true).map(|w| icon_px + f32::from(sp(0.5)) + w)
        }
        None => Some(icon_px),
    };
    let el = named(id, label)
        .flex_none()
        .flex()
        .items_center()
        .gap(sp(0.5))
        .text_color(theme::color(cx, Token::MutedForeground))
        .child(Icon::new(icon).size(IconSize::Xs))
        .children(value.map(|v| text::tabular(div()).child(text::Label::new(v).exact())))
        .into_any_element();
    (el, exact)
}

/// The agent's mark and the counts after the title, in their fixed order.
/// `give_way`: a row's counts give way whole when short of room; a card's keep their line.
pub(crate) fn details(f: &RowFacts, id: &str, give_way: bool, cx: &App) -> Option<AnyElement> {
    let mut marks: Vec<(AnyElement, Option<f32>)> = Vec::new();
    let agent = f
        .agent
        .as_ref()
        .map(|mark| crate::agent_session::row_agent_mark(&f.id, mark, cx));
    if !f.tags.is_empty() {
        let n = f.tags.len();
        let label = format!(
            "{n} {}: {}",
            if n == 1 { "tag" } else { "tags" },
            f.tags.join(", ")
        );
        marks.push(count(
            format!("{id}-tags"),
            label,
            IconName::Tag,
            Some(n.to_string()),
            cx,
        ));
    }
    if f.attachments > 0 {
        let n = f.attachments;
        let label = format!("{n} {}", if n == 1 { "file" } else { "files" });
        marks.push(count(
            format!("{id}-files"),
            label,
            IconName::Paperclip,
            Some(n.to_string()),
            cx,
        ));
    }
    if f.comments > 0 {
        let n = f.comments;
        let label = format!("{n} {}", if n == 1 { "comment" } else { "comments" });
        marks.push(count(
            format!("{id}-comments"),
            label,
            IconName::MessageSquare,
            Some(n.to_string()),
            cx,
        ));
    }
    if let Some((done, total)) = f.progress {
        marks.push(count(
            format!("{id}-subtasks"),
            format!("{done} of {total} subtasks done"),
            IconName::ListTree,
            Some(format!("{done}/{total}")),
            cx,
        ));
    }
    if f.blocked {
        marks.push(count(
            format!("{id}-blocked"),
            "Blocked".into(),
            IconName::CircleDashed,
            None,
            cx,
        ));
    }
    if f.waiting {
        marks.push(count(
            format!("{id}-waiting"),
            "Waiting".into(),
            IconName::Hourglass,
            None,
            cx,
        ));
    }
    if f.repeats {
        marks.push(count(
            format!("{id}-repeats"),
            "Repeats".into(),
            IconName::Repeat,
            None,
            cx,
        ));
    }
    if marks.is_empty() && agent.is_none() {
        return None;
    }
    if !give_way {
        return Some(
            text::font(
                div().flex().items_center().gap(sp(2.5)),
                Family::Sans,
                Token::TextXs,
                Token::FontWeightRegular,
                cx,
            )
            .children(agent.map(|a| div().flex_none().child(a)))
            .children(marks.into_iter().map(|(m, _)| m))
            .into_any_element(),
        );
    }
    // The counts give way whole, from their start (React's `COUNTS_FROM_END`, MOD-138): laid out
    // from the end on one 20 px line, what doesn't fit wraps onto a second line the box hides.
    // Reversed into a reversed row, they still read in their own order.
    // Each count's box is cut from snapped offsets from the end (Chromium's one inline run), so
    // their device-pixel rounding doesn't add up across them; until the figures are measured,
    // each keeps its own.
    let gap = f32::from(sp(2.5));
    let mut right = 0f32;
    let mut cut: Vec<AnyElement> = Vec::with_capacity(marks.len());
    let all_known = marks.iter().all(|(_, w)| w.is_some());
    for (m, w) in marks.into_iter().rev() {
        match w.filter(|_| all_known) {
            Some(w) => {
                let left = right - w;
                let box_w = moduo_ui::measured::snap(right) - moduo_ui::measured::snap(left);
                cut.push(div().flex_none().w(px(box_w)).child(m).into_any_element());
                right = left - gap;
            }
            None => cut.push(m),
        }
    }
    let marks = cut;
    let counts = (!marks.is_empty()).then(|| {
        div()
            .id(SharedString::from(format!("{id}-counts")))
            .flex()
            .flex_row_reverse()
            .flex_wrap()
            .items_center()
            .min_w_0()
            .h(sp(5.))
            .overflow_hidden()
            .gap_x(sp(2.5))
            .gap_y(sp(4.))
            .py(px(1.)) // design-literal: py-px
            .children(marks)
    });
    Some(
        text::font(
            div()
                .flex()
                .flex_grow(1.)
                // The agent's dot always keeps its room (`min-w-3`).
                .min_w(if agent.is_some() { sp(3.) } else { px(0.) }) // design-literal: min-w-0 without a mark
                .items_center()
                .gap(sp(2.5))
                .overflow_hidden(),
            Family::Sans,
            Token::TextXs,
            Token::FontWeightRegular,
            cx,
        )
        .children(agent)
        .children(counts)
        .into_any_element(),
    )
}

/// Quiet words after the title, in the cells' face.
fn quiet(el: impl IntoElement + Styled + ParentElement, cx: &App) -> AnyElement {
    text::font(
        el,
        Family::Sans,
        Token::TextXs,
        Token::FontWeightRegular,
        cx,
    )
    .text_color(theme::color(cx, Token::MutedForeground))
    .whitespace_nowrap()
    .into_any_element()
}

/// One read-only task row from its facts.
pub fn task_row(
    f: &RowFacts,
    cols: &RowColumns,
    ctx: &RowCtx,
    parent: Option<bool>,
    fixes: Option<AnyElement>,
    cx: &App,
) -> Row {
    let id = row_id(&f.id);
    let (glyph, tone) = status_glyph(f.glyph);
    let lead = findable(
        div()
            .id(SharedString::from(format!("{id}-glyph")))
            .aria_label(f.status_name.clone()),
    )
    .flex()
    .items_center()
    .justify_center()
    .child(StatusIcon::new(glyph).color(theme::color(cx, tone)))
    .when_some(ctx.on_status_menu.clone(), |el, press| {
        let tid = f.id.to_string();
        el.on_mouse_down(MouseButton::Right, move |_, w, cx| {
            cx.stop_propagation();
            press(tid.clone(), w, cx);
        })
    });
    let anchor_of = |slot: AnchorSlot| {
        ctx.anchor
            .as_ref()
            .filter(|(tid, s, _)| tid.as_ref() == f.id.as_ref() && *s == slot)
            .map(|(_, _, wrap)| wrap.clone())
    };
    let lead = match anchor_of(AnchorSlot::Glyph) {
        Some(wrap) => wrap(lead.into_any_element()),
        None => lead.into_any_element(),
    };

    let mut row = Row::new(id.clone())
        .done(f.done)
        .quiet_title(f.blocked)
        .lead(lead)
        .title(f.title.clone());
    if ctx.expand_slot {
        let slot = div()
            .flex_none()
            .size(sp(4.))
            .flex()
            .items_center()
            .justify_center();
        let slot = match parent {
            Some(open) => {
                let (tid, on) = (f.id.to_string(), ctx.on_expand.clone());
                let label = if open {
                    "Collapse subtasks"
                } else {
                    "Expand subtasks"
                };
                slot.child(
                    findable(
                        div()
                            .id(SharedString::from(format!("{id}-expand")))
                            .aria_label(SharedString::from(label)),
                    )
                    .flex()
                    .items_center()
                    .text_color(theme::color(cx, Token::MutedForeground))
                    .when(f.done, |el| el.opacity(0.4)) // design-literal: opacity-40, a closed parent's chevron
                    .on_click(move |_, w, cx| {
                        cx.stop_propagation();
                        if let Some(on) = &on {
                            on(tid.clone(), w, cx);
                        }
                    })
                    .child(
                        Icon::new(if open {
                            IconName::ChevronDown
                        } else {
                            IconName::ChevronRight
                        })
                        .size(IconSize::Xs),
                    ),
                )
            }
            None => slot,
        };
        row = row.before(slot);
    }
    if let Some(source) = &f.source {
        row = row.inline(quiet(
            named(format!("{id}-source"), source.clone()).child(text::Label::new(source.clone())),
            cx,
        ));
    }
    // The project's words.
    let mut anchor = div().relative().flex_none().h(sp(5.)).flex().items_center();
    if let Some(project) = &f.project {
        let mark: AnyElement = if f.inbox {
            Icon::new(IconName::Inbox)
                .size(IconSize::Xs)
                .into_any_element()
        } else {
            div()
                .flex_none()
                .size(sp(1.5))
                .rounded_full()
                .bg(AvatarHue::Gray.color(cx))
                .into_any_element()
        };
        anchor = anchor.child(quiet(
            named(format!("{id}-project"), format!("Project: {project}"))
                .px(sp(1.))
                .flex()
                .items_center()
                .gap(sp(1.5))
                .child(mark)
                .child(text::Label::new(project.clone())),
            cx,
        ));
    }
    if f.project.is_some() {
        row = row.inline(anchor);
    }
    // A late row's fixes sit at the title cell's end, beside the details (React's `fixesOver`:
    // `end-full me-2.5` with details, `end-0` without), on the row's own surface.
    let d = details(f, &id, true, cx);
    match fixes {
        Some(fx) => {
            let over = div().absolute().top_0().bottom_0().flex().child(fx);
            let over = if d.is_some() {
                over.right(moduo_ui::gpui::relative(1.)).mr(sp(2.5))
            } else {
                over.right_0()
            };
            row = row.meta(
                div()
                    .relative()
                    .min_w_0()
                    .min_h(sp(5.))
                    .flex()
                    .items_center()
                    .children(d)
                    .child(over),
            );
        }
        None => {
            if let Some(d) = d {
                row = row.meta(d);
            }
        }
    }
    if cols.priority {
        row = row.column(
            div()
                .flex_none()
                .w(theme::px(cx, Token::IconSm))
                .flex()
                .justify_center()
                .text_color(theme::color(cx, Token::MutedForeground))
                .when(f.priority > 0, |el| el.child(PriorityIcon::new(f.priority))),
        );
    }
    if cols.date {
        let cell = f.date.as_ref().map(|d| {
            let tone = if d.drifted {
                Token::Foreground
            } else {
                Token::MutedForeground
            };
            named(format!("{id}-date"), d.description.clone())
                .flex()
                .items_center()
                .gap(sp(1.))
                .text_color(theme::color(cx, tone))
                .when(d.kind == DateKind::Scheduled, |el| {
                    el.child(Icon::new(IconName::Clock).size(IconSize::Xs))
                })
                .child(
                    text::tabular(named(format!("{}-when", f.id), d.label.clone()))
                        .child(text::Label::new(d.label.clone())),
                )
        });
        let cell = cell.map(|c| match ctx.on_date.clone() {
            Some(on) => {
                let tid = f.id.to_string();
                c.on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                    .on_click(move |_, w, cx| {
                        cx.stop_propagation();
                        on(tid.clone(), w, cx);
                    })
                    .into_any_element()
            }
            None => c.into_any_element(),
        });
        let column = div()
            .flex_none()
            .min_w(px(ctx.date_px))
            .px(sp(1.))
            .flex()
            .justify_end()
            .children(cell)
            .into_any_element();
        row = row.column(match anchor_of(AnchorSlot::Date) {
            Some(wrap) => wrap(column),
            None => column,
        });
    }
    if cols.assignee {
        let face = f.assignee.as_ref().map(|(uid, name)| {
            let label = if name.is_empty() {
                "Assignee".to_string()
            } else {
                format!("Assignee: {name}")
            };
            let avatar = AssigneeAvatar::new(format!("{id}-face")).size(AssigneeSize::Icon);
            let avatar = if name.is_empty() {
                avatar.unknown()
            } else {
                avatar.person(uid.clone(), name.clone(), None)
            };
            named(format!("{id}-assignee"), label).flex().child(avatar)
        });
        row = row.column(
            div()
                .flex_none()
                .size(theme::px(cx, Token::Icon))
                .flex()
                .items_center()
                .justify_center()
                .children(face),
        );
    }
    if cols.queue {
        let mut cell = div()
            .flex_none()
            .w(theme::px(cx, Token::Icon))
            .flex()
            .items_center()
            .justify_center();
        let shown = f.queued || ctx.selected.contains(&f.id) || ctx.hovered.as_ref() == Some(&f.id);
        if !f.done && (ctx.can_edit || f.queued) {
            let (tid, on) = (f.id.to_string(), ctx.on_queue.clone());
            let label = match (ctx.can_edit, f.queued) {
                (true, true) => "Remove from Focus",
                (true, false) => "Add to Focus",
                _ => "In your Focus",
            };
            // Mine: the accent's; offered: the muted tone at 40% (`text-muted-foreground/40`).
            let tone = if f.queued {
                theme::color(cx, Token::Primary)
            } else {
                theme::color_alpha(cx, Token::MutedForeground, 40.0)
            };
            cell = cell.child(
                named(format!("{id}-queue"), label.into())
                    .flex()
                    .items_center()
                    .text_color(tone)
                    .on_click(move |_, w, cx| {
                        cx.stop_propagation();
                        if let Some(on) = &on {
                            on(tid.clone(), w, cx);
                        }
                    })
                    .size(theme::px(cx, Token::IconSm))
                    // The glyph is drawn only where it shows (hover, selection, queued): a hidden
                    // one per row would cost every frame of a long list.
                    .when(shown, |el| {
                        el.child(Icon::new(IconName::ListChecks).size(IconSize::Sm))
                    }),
            );
        }
        row = row.column(cell);
    }
    // A row without a date column still hangs its date panel from its end (d on a dateless
    // view).
    if !cols.date {
        if let Some(wrap) = anchor_of(AnchorSlot::Date) {
            row = row.column(wrap(div().into_any_element()));
        }
    }
    row
}
