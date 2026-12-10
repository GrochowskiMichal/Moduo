//! The Board's drawing (NT-38, NV-13; `task-board-view.tsx` :1042, :1195-1370, `board-parts.tsx`
//! :87-206; old `board.rs` `Render for TaskBoard`, `board_parts.rs`): columns of `--board-col-w`,
//! each a header and its own lazy scroller; or, with lanes, the column headers on top and a lane
//! header over each row of cells. Every width comes from `--board-col-w`, so the board never
//! reflows; a folded column is a 32 px button.
//!
//! Keys: the board `board` (focusable, the Board's keys), a column `colcell-<key>` (its stack
//! `colcell-<key>-stack`), its header `col-<key>` (`-count`, `-mark`, `-add`, `-more`), a folded
//! column `col-<key>-toggle`, a lane `lane-<key>`, a lane cell `lane-<lane>-col-<column>` (its
//! "more" `-more`), a card `card-<id>` inside `board/card/<id>`.

use std::borrow::Cow;

use moduo_tasks_core::board::{BoardAdd, BoardColumn, BoardLane, BoardMark};
use moduo_tokens::Token;
use moduo_ui::icon::icon_in;
use moduo_ui::primitives::{
    DropdownMenu, EmptySize, EmptyState, GroupHeader, IconButton, IconButtonSize, MenuState,
    Overlays, VirtualStack, OVERSCAN,
};
use moduo_ui::rune::{self, El, PointerButton, PointerEvent, Tx};
use moduo_ui::style::{inset_ring, ring};
use moduo_ui::text::{self, Family};
use moduo_ui::{sp, theme, IconName, IconSize};

use super::card::{card, CardCx};
use super::{
    add_label, empty_words, folded_label, initials, lane_cell_id, more_words, options_label, Bounds,
};
use crate::host::{on, on_key, TasksHost};
use crate::keys::BOARD_SCOPES;
use crate::rail::menu_model::menu_model;
use crate::timeline::header::hairline;
use crate::ui::TasksUi;

pub use super::card::{card_key, CardCx as BoardCardCx};

/// The column stack's estimate for a card not yet built (`sp(16)`, as the old stack's).
fn card_estimate() -> f32 {
    sp(16.0)
}

/// Records a drop cell's box (`cell:<id>`) as drawn.
fn measured<S: TasksHost>(el: El, cell: &str) -> El {
    let key = format!("cell:{cell}");
    el.on_layout_tx(move |s: &mut S, r: [f32; 4], tx: &mut Tx| {
        let b = Bounds::new(r[0], r[1], r[2], r[3]);
        crate::ui::write_if(
            &mut s.tasks().board,
            |d| d.rects.get(&key) != Some(&b),
            |d| d.record_rect(key.clone(), b),
        );
        tx.live_only();
    })
}

/// The whole Board: columns, or the lane board; the Board's keys on the focusable container.
pub fn board_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    let body = if t.board.lanes().is_empty() {
        let columns: Vec<El> = t
            .board
            .columns()
            .iter()
            .map(|c| column_view::<S>(t, c, ov))
            .collect();
        rune::row()
            .key("board-columns")
            .w_full()
            .h_full()
            .min_h(0.0)
            .gap(sp(3.0))
            .pb(sp(1.0))
            .scroll_x()
            .children(columns)
    } else {
        lane_board_view::<S>(t, ov)
    };
    rune::col()
        .key("board")
        .label("Board")
        .focusable(true)
        .on_key(on_key::<S>(BOARD_SCOPES))
        .w_full()
        .h_full()
        .min_h(0.0)
        .child(body)
        .children([drag_capture_view::<S>(t)])
}

/// One column without lanes (`BoardColumnView`): its header, then its own lazy scroller.
pub fn column_view<S: TasksHost>(t: &TasksUi, c: &BoardColumn, ov: &mut Overlays) -> El {
    if t.board.folded(c) {
        return folded_column_view::<S>(t, c);
    }
    let cell = format!("colcell-{}", c.key);
    let body = if c.tasks.is_empty() {
        empty_cell_view::<S>(t, c)
    } else {
        let ids = t.board.column_ids(&c.key);
        let (keys, cx) = (ids.clone(), CardCx::of(t));
        let n = ids.len();
        let reveal = (*t.ctx.cursor)
            .clone()
            .filter(|id| ids.iter().any(|x| x == id));
        VirtualStack::<S>::new(
            format!("{cell}-stack"),
            n,
            card_estimate(),
            move |_, i| Cow::Owned(keys[i].clone()),
            move |_, i| {
                let gap = if i + 1 < n { sp(1.5) } else { 0.0 };
                card::<S>(&cx, &ids[i], gap)
            },
        )
        .reveal(reveal)
        .overscan(OVERSCAN.0, OVERSCAN.1)
        // The column's cards run to its edge: the web's column scroller reserves no gutter.
        .overlay_bar()
        .build()
    };
    measured::<S>(
        rune::col()
            .key(cell.clone())
            .label(c.label.clone())
            .w(theme::px(Token::BoardColW))
            .h_full()
            .min_h(0.0),
        &cell,
    )
    .child(
        rune::col()
            .mb(sp(1.5))
            .px(sp(1.0))
            .child(header_view::<S>(t, c, ov)),
    )
    .child(
        rune::col()
            .grow(1.0)
            .min_h(0.0)
            .padding(sp(1.0))
            .radius(theme::px(Token::RadiusMd))
            .child(body),
    )
}

/// The board with lanes (`LaneBoard`): the column headers on top, then each lane's header and
/// its row of cells; a cell shows 20 cards, then "+ n more".
pub fn lane_board_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    let b = &t.board;
    let col_w = theme::px(Token::BoardColW);
    let heads: Vec<El> = b
        .columns()
        .iter()
        .map(|c| {
            if b.folded(c) {
                folded_column_view::<S>(t, c)
            } else {
                rune::col()
                    .w(col_w)
                    .px(sp(1.0))
                    .child(header_view::<S>(t, c, ov))
            }
        })
        .collect();
    let lanes: Vec<El> = b
        .lanes()
        .iter()
        .map(|lane| lane_view::<S>(t, lane))
        .collect();
    rune::col()
        .key("board-lanes")
        .w_full()
        .h_full()
        .min_h(0.0)
        .pb(sp(1.0))
        .scroll_xy()
        .child(
            rune::row()
                .gap(sp(3.0))
                .pb(sp(1.5))
                .fill(theme::c(Token::Background))
                .children(heads),
        )
        .children(lanes)
}

/// One lane: its header (fold, count, mark), then its row of cells unless folded.
fn lane_view<S: TasksHost>(t: &TasksUi, lane: &BoardLane) -> El {
    let b = &t.board;
    let cursor = t.ctx.cursor.as_deref();
    let folded = b.lane_folded(lane, cursor);
    let fold_key = b.lane_fold_key(lane);
    let mut head = GroupHeader::<S>::new(format!("lane-{}", lane.key), lane.label.clone())
        .collapsed(folded)
        .on_toggle(on::<S>(move |t| t.board.toggle_lane(&fold_key, &mut t.out)));
    if !lane.tasks.is_empty() {
        head = head.count(lane.tasks.len().to_string());
    }
    // `BoardMarkView` draws nothing for no mark, but the header keeps the slot (and its gap).
    head = head.leading(
        mark_view(&format!("lane-{}-mark", lane.key), &lane.mark).unwrap_or_else(rune::el),
    );
    let cells = (!folded).then(|| {
        let cx = CardCx::of(t);
        let cells: Vec<El> = b
            .columns()
            .iter()
            .map(|c| {
                if b.folded(c) {
                    return rune::el().w(sp(8.0));
                }
                lane_cell::<S>(t, &cx, lane, c)
            })
            .collect();
        rune::row()
            .gap(sp(3.0))
            .pt(sp(1.0))
            // `pb-2` plus the line of layout the CSS border takes (Rune's draws over the box).
            .pb(sp(2.0) + hairline())
            .border_sides([0.0, 0.0, hairline(), 0.0], theme::c(Token::Hairline))
            .children(cells)
    });
    rune::col()
        .pt(sp(2.0))
        .child(
            rune::col()
                .self_start()
                .min_w(sp(60.0))
                .radius(theme::px(Token::RadiusMd))
                .fill(theme::c(Token::Background))
                .child(head.build()),
        )
        .children(cells)
}

/// A column's part of a lane: its cards (20, all when opened, the cursor's always) and "more".
fn lane_cell<S: TasksHost>(t: &TasksUi, cx: &CardCx, lane: &BoardLane, c: &BoardColumn) -> El {
    let cell = lane_cell_id(lane, c);
    let (drawn, rest) = t.board.lane_cell(lane, c, t.ctx.cursor.as_deref());
    let open = t.board.more_open(&cell);
    let more = more_words(rest, open).map(|words| {
        let key = cell.clone();
        ring(
            rune::row()
                .key(format!("{cell}-more"))
                .role("button")
                .label(words.clone())
                .focusable(true)
                .self_start()
                .px(sp(1.0))
                .radius(theme::px(Token::RadiusSm))
                .hover_fill(theme::c(Token::StateHover))
                .on_press(on::<S>(move |t| t.board.toggle_more(&key)))
                .child(text::styled(
                    words,
                    text::font(Family::Sans, Token::TextXs, Token::FontWeightRegular),
                    Token::MutedForeground,
                )),
        )
    });
    let cards: Vec<El> = drawn
        .iter()
        .map(|task| card::<S>(cx, &task.id, 0.0))
        .collect();
    measured::<S>(
        rune::col()
            .key(cell.clone())
            .label(c.label.clone())
            .w(theme::px(Token::BoardColW))
            .min_h(sp(12.0))
            .gap(sp(1.5))
            .padding(sp(1.0))
            .radius(theme::px(Token::RadiusMd)),
        &cell,
    )
    .children(cards)
    .children(more)
}

/// One card from its facts (`TaskCard`); a press calls `press_card` then `select`.
pub fn card_view<S: TasksHost>(t: &TasksUi, id: &str) -> El {
    card::<S>(&CardCx::of(t), id, 0.0)
}

/// What a column or lane leads with (`BoardMarkView`), keyed `id`; nothing for no mark.
pub fn mark_view(id: &str, mark: &Option<BoardMark>) -> Option<El> {
    super::card::mark(id, mark)
}

fn menu_lens<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut s.tasks().board.col_menu
}

/// A column's header (`BoardColumnHeader`): mark · name · count · "+" (always) · ⋯ → Fold (on
/// hover).
pub fn header_view<S: TasksHost>(t: &TasksUi, c: &BoardColumn, ov: &mut Overlays) -> El {
    let id = format!("col-{}", c.key);
    let mut h = GroupHeader::<S>::new(id.clone(), c.label.clone());
    if !c.tasks.is_empty() {
        h = h.count(c.tasks.len().to_string());
    }
    if let Some(m) = mark_view(&format!("{id}-mark"), &c.mark) {
        h = h.leading(m);
    }
    // One menu state serves every header: a press on this trigger makes it this column's.
    let closed = MenuState::default();
    let state = if t.board.menu_for() == Some(c.key.as_str()) {
        &t.board.col_menu
    } else {
        &closed
    };
    let trigger = IconButton::new(IconName::MoreHorizontal, options_label(c))
        .key(format!("{id}-more"))
        .size(IconButtonSize::Sm)
        .build();
    let menu = DropdownMenu::new(
        format!("{id}-menu"),
        trigger,
        menu_model::<S>(&super::column_menu(c)),
        state,
        menu_lens::<S>,
    )
    .build(ov);
    let key = c.key.clone();
    let menu = rune::row().child(menu).on_any_press(
        move |s: &mut S, _: PointerButton, p: PointerEvent, _: &mut Tx| {
            if p.x >= 0.0 && p.y >= 0.0 && p.x <= p.w && p.y <= p.h {
                s.tasks().board.set_menu_for(&key);
            }
        },
    );
    h = h.actions(menu);
    if !matches!(c.add, BoardAdd::None) {
        let disabled = matches!(c.add, BoardAdd::Disabled { .. });
        let key = c.key.clone();
        h = h.persistent_actions(
            IconButton::new(IconName::Plus, add_label(c))
                .key(format!("{id}-add"))
                .size(IconButtonSize::Sm)
                .disabled(disabled)
                .on_press(on::<S>(move |t| {
                    let (ctx, out) = (&t.ctx, &mut t.out);
                    t.board.add(&key, ctx, out);
                }))
                .build(),
        );
    }
    h.build()
}

/// A folded column (`FoldedColumn`, 53b): a 32 px button of mark (or initials), count and
/// chevron; a press unfolds it.
pub fn folded_column_view<S: TasksHost>(_t: &TasksUi, c: &BoardColumn) -> El {
    let key = c.key.clone();
    let lead = mark_view(&format!("col-{}-mark", c.key), &c.mark).unwrap_or_else(|| {
        text::styled(
            initials(&c.label),
            text::font(Family::Sans, Token::Text2xs, Token::FontWeightMedium),
            Token::MutedForeground,
        )
    });
    let count = text::styled(
        c.tasks.len().to_string(),
        text::font(Family::Sans, Token::TextXs, Token::FontWeightRegular).features("'tnum' 1"),
        Token::MutedForeground,
    );
    ring(
        rune::col()
            .key(format!("col-{}-toggle", c.key))
            .role("button")
            .label(folded_label(c))
            .focusable(true)
            .w(sp(8.0))
            .self_start()
            .items_center()
            .gap(sp(1.5))
            .py(sp(2.0))
            .radius(theme::px(Token::RadiusMd))
            .box_shadow(inset_ring(theme::c(Token::Hairline)))
            .hover_fill(theme::c(Token::StateHover))
            .on_press(on::<S>(move |t| t.board.toggle_fold(&key, &mut t.out)))
            .child(lead)
            .child(count)
            .child(icon_in(
                IconName::ChevronRight,
                IconSize::Xs,
                Token::SubtleForeground,
            )),
    )
}

/// "Drop tasks here" or "Empty" (`empty_words`; `EmptyState size="inline"`).
pub fn empty_cell_view<S: TasksHost>(t: &TasksUi, c: &BoardColumn) -> El {
    EmptyState::new(empty_words(c, *t.ctx.can_edit))
        .size(EmptySize::Inline)
        .key(format!("colcell-{}-empty", c.key))
        .build()
}

/// The drag's pointer: Rune's `on_drag` holds the pointer on the pressed card until the release,
/// so no layer over the window is needed (the old GPUI `drag_capture`); this marks the drag for a
/// reader and for tests while one is in progress.
pub fn drag_capture_view<S: TasksHost>(t: &TasksUi) -> El {
    match t.board.dragging() {
        Some(id) => rune::el()
            .key("board-drag-capture")
            .label(format!("Moving {id}")),
        None => rune::el(),
    }
}
