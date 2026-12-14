//! A Board card's drawing (`task-card.tsx` :157-468, old `board_parts.rs` `card_el`): the status
//! glyph, the title and one meta line (priority, date, the quiet counts, then Focus and the
//! assignee at the end). Built from the card's [`RowFacts`] alone, so a column's lazy rows can
//! build one from what they captured.

use std::collections::HashMap;
use std::rc::Rc;

use moduo_tasks_core::board::BoardMark;
use moduo_tasks_core::GroupBy;
use moduo_tokens::Token;
use moduo_ui::icon::{icon, icon_in};
use moduo_ui::primitives::{
    nav_row_dot, AssigneeAvatar, AssigneeSize, AvatarHue, ItemCard, PriorityIcon, StatusIcon,
};
use moduo_ui::rune::{self, Drag, El, Phase, Tx};
use moduo_ui::text::{self, Family};
use moduo_ui::{sp, theme, IconName, IconSize};

use super::{assignee_label, priority_bars, Bounds};
use crate::facts::RowFacts;
use crate::host::{on, on_tx, TasksHost};
use crate::rail::menu_model::status_glyph;
use crate::row::{row_marks, status_tone};
use crate::ui::TasksUi;
use crate::words::DateKind;

/// What every card of a view pass shares (captured by a column's lazy rows).
#[derive(Clone)]
pub struct CardCx {
    pub facts: Rc<HashMap<String, Rc<RowFacts>>>,
    pub cursor: Option<String>,
    /// Solo workspaces and My tasks leave the avatar out (D4-4).
    pub show_assignee: bool,
    /// The card being dragged: it fades where it sits.
    pub dragging: Option<String>,
}

impl CardCx {
    pub fn of(t: &TasksUi) -> Self {
        Self {
            facts: t.board.cards(),
            cursor: (*t.ctx.cursor).clone(),
            show_assignee: t.board.show_assignee(),
            dragging: t.board.dragging().map(str::to_string),
        }
    }
}

/// A card's element key (`card-<id>`); its parts are `card-<id>-glyph`, `-date`, `-comments`, ….
pub fn card_key(id: &str) -> String {
    format!("card-{id}")
}

/// Quiet small words (`text-xs text-muted-foreground`).
fn small(s: impl Into<String>, tone: Token) -> El {
    text::styled(
        s,
        text::font(Family::Sans, Token::TextXs, Token::FontWeightRegular).features("'tnum' 1"),
        tone,
    )
}

/// The meta line: priority, date, the quiet counts, then Focus and the face at the end.
fn meta(f: &RowFacts, id: &str, show_assignee: bool) -> Option<El> {
    let mut parts: Vec<El> = Vec::new();
    if f.priority > 0 {
        // `size-icon-sm` (`PriorityMark`).
        parts.push(
            rune::row()
                .w(theme::px(Token::IconSm))
                .items_center()
                .child(
                    PriorityIcon::new(f.priority)
                        .color(theme::c(Token::MutedForeground))
                        .build(),
                ),
        );
    }
    if let Some(d) = &f.date {
        let tone = if d.drifted {
            Token::Foreground
        } else {
            Token::MutedForeground
        };
        // `DateCell` is a button with `px-1`.
        let mut date = rune::row()
            .key(format!("{id}-date"))
            .label(d.description.clone())
            .items_center()
            .gap(sp(1.0))
            .px(sp(1.0));
        if d.kind == DateKind::Scheduled {
            date = date.child(icon_in(IconName::Clock, IconSize::Xs, tone));
        }
        parts.push(date.child(small(d.label.clone(), tone)));
    }
    // The quiet counts, keyed as the card's (`card-<id>-comments`), in the List's order.
    let row_prefix = crate::row::row_id(&f.id);
    for m in row_marks(f) {
        let key = m.id.replacen(&row_prefix, id, 1);
        let muted = theme::c(Token::MutedForeground);
        let mut el = rune::row()
            .key(key)
            .role("label")
            .label(m.label)
            .items_center()
            .gap(sp(0.5))
            .child(icon(m.icon, IconSize::Xs, muted));
        if let Some(v) = m.value {
            el = el.child(small(v, Token::MutedForeground));
        }
        parts.push(el);
    }
    let mut end: Vec<El> = Vec::new();
    if f.queued && !f.done {
        end.push(
            rune::row()
                .key(format!("{id}-queue"))
                .label("In your Focus")
                .items_center()
                .child(icon_in(IconName::ListChecks, IconSize::Sm, Token::Primary)),
        );
    }
    if let (true, Some((uid, name)), Some(label)) =
        (show_assignee, f.assignee.as_ref(), assignee_label(f))
    {
        let avatar = AssigneeAvatar::new(format!("{id}-face")).size(AssigneeSize::Icon);
        let avatar = if name.is_empty() {
            avatar.unknown()
        } else {
            avatar.person(uid.clone(), name.clone(), None)
        };
        end.push(
            rune::row()
                .key(format!("{id}-assignee"))
                .label(label)
                .items_center()
                .child(avatar.build()),
        );
    }
    if !end.is_empty() {
        // `ms-auto`: the end group takes the rest of the line, its marks at the end (no spacer,
        // which would add a gap of its own and wrap the line early).
        parts.push(
            rune::row()
                .grow(1.0)
                .justify_end()
                .items_center()
                .gap(sp(1.5))
                .children(end),
        );
    }
    (!parts.is_empty()).then(|| {
        rune::row()
            .grow(1.0)
            .min_w(0.0)
            .flex_wrap()
            .items_center()
            // `gap-x-2.5 gap-y-1`
            .gaps(sp(1.0), sp(2.5))
            .children(parts)
    })
}

/// One card from its facts (`TaskCard`), the whole card the drag handle (NT-39): a press puts
/// the cursor on it and may start a drag; its box is recorded for the drop. `gap` is the space
/// under it, counted in its box (a column stack's `gap-1.5`).
pub fn card<S: TasksHost>(cx: &CardCx, task_id: &str, gap: f32) -> El {
    let id = card_key(task_id);
    let Some(f) = cx.facts.get(task_id) else {
        return rune::el().key(format!("board/card/{task_id}"));
    };
    let glyph = StatusIcon::new(status_glyph(f.glyph))
        .color(theme::c(status_tone(f.glyph)))
        .build();
    let mut item = ItemCard::<S>::new(id.clone(), f.title.clone())
        .selected(cx.cursor.as_deref() == Some(task_id))
        .done(f.done)
        .dragging(cx.dragging.as_deref() == Some(task_id))
        .quiet_title(f.blocked && !f.done)
        .lead(format!("{id}-glyph"), f.status_name.clone(), glyph);
    if let Some(m) = meta(f, &id, cx.show_assignee) {
        item = item.meta(m);
    }
    let (rect_key, tid) = (format!("card:{task_id}"), task_id.to_string());
    rune::col()
        .key(format!("board/card/{task_id}"))
        .min_w(0.0)
        .pb(gap)
        .on_layout_tx(move |s: &mut S, r: [f32; 4], tx: &mut Tx| {
            let b = Bounds::new(r[0], r[1], r[2], r[3]);
            crate::ui::write_if(
                &mut s.tasks().board,
                |d| d.rects.get(&rect_key) != Some(&b),
                |d| d.record_rect(rect_key.clone(), b),
            );
            tx.live_only();
        })
        .on_drag(move |s: &mut S, d: &mut Drag, tx: &mut Tx| {
            let at = {
                let p = d.window_point();
                (p[0], p[1])
            };
            let id = tid.clone();
            match d.phase {
                Phase::Down => on_tx::<S>(move |t| {
                    let (ctx, out) = (&t.ctx, &mut t.out);
                    t.board.press_card(&id, at, ctx);
                    t.board.select(&id, ctx, out);
                })(s, tx),
                Phase::Move => on::<S>(move |t| t.board.drag_move(at, true))(s),
                Phase::Up if d.cancelled() => on::<S>(|t| {
                    t.board.cancel_drag();
                })(s),
                Phase::Up => on::<S>(move |t| {
                    let (ctx, out) = (&t.ctx, &mut t.out);
                    t.board.drag_up(at, ctx, out);
                })(s),
            }
        })
        .child(item.build())
}

/// What a column or lane leads with (`BoardMarkView`), keyed `id`; nothing for no mark.
pub fn mark(id: &str, mark: &Option<BoardMark>) -> Option<El> {
    let muted = theme::c(Token::MutedForeground);
    let el = match mark.as_ref()? {
        BoardMark::Status { category } => {
            let glyph = crate::facts::Glyph::of(*category);
            StatusIcon::new(status_glyph(glyph)).color(muted).build()
        }
        BoardMark::Dot { .. } => nav_row_dot(AvatarHue::Gray),
        BoardMark::Group { group_by, key } => match group_by {
            GroupBy::Priority => PriorityIcon::new(priority_bars(key)).color(muted).build(),
            _ => return None,
        },
    };
    Some(
        rune::row()
            .key(id.to_string())
            .label(id.to_string())
            .items_center()
            .child(el),
    )
}
