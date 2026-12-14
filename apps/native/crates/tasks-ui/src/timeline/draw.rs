//! The Timeline's drawing (NT-46, NV-14; `task-timeline-view.tsx`, `timeline-canvas-parts.tsx`
//! :20-45, `timeline-no-date-panel.tsx`; old `timeline_view.rs` `Render`, `timeline_track.rs`
//! `body`, `no_date_panel`): the toolbar, the due picker d opens, then under a hairline the
//! header and the body, and the no-date panel below.
//!
//! The body is the grid (day lines, weekends, month lines, today's line) under one lazy stack of
//! rows, the name column's card and hairline drawn once under every row. Keys: `timeline`
//! (focusable, the Timeline's keys), `timeline-track` (its box is the one a pointer's day is read
//! against), `timeline-today`, `timeline-rows`, `timeline-no-date-panel`,
//! `timeline-undated-<id>`.

use std::borrow::Cow;
use std::rc::Rc;

use moduo_tokens::Token;
use moduo_ui::primitives::{DropdownMenu, MenuState, Overlays, VirtualStack, OVERSCAN};
use moduo_ui::rune::{self, El, ScrollSpec, Tx, WheelEvent};
use moduo_ui::text::{self, Family};
use moduo_ui::{sp, theme};

use super::header::{hairline, header_view, name_width, toolbar_view};
use super::marks::{dep_parts, row_el, row_height, RowsCx};
use super::TimelineGrab;
use crate::board::Bounds;
use crate::host::{on, on_key, TasksHost};
use crate::keys::TIMELINE_SCOPES;
use crate::rail::menu_model::menu_model;
use crate::ui::TasksUi;

fn date_menu_lens<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut s.tasks().timeline.date_menu
}

/// The due picker d opened (`date_menu`), under an empty anchor below the toolbar.
fn date_picker<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> Option<El> {
    let menu = t.timeline.date_menu(&t.ctx)?;
    if !t.timeline.date_menu.is_open() {
        return None;
    }
    Some(
        DropdownMenu::new(
            "timeline-date-picker",
            rune::el().key("timeline-date-anchor"),
            menu_model::<S>(&menu),
            &t.timeline.date_menu,
            date_menu_lens::<S>,
        )
        .build(ov),
    )
}

/// The whole Timeline: toolbar, the date picker, header, body, no-date panel and the drag layer.
pub fn timeline_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    rune::col()
        .key("timeline-view")
        .w_full()
        .h_full()
        .min_h(0.0)
        .child(toolbar_view::<S>(t))
        .children(date_picker::<S>(t, ov))
        .child(
            rune::col()
                .key("timeline")
                .label("Timeline")
                .focusable(true)
                .on_key(on_key::<S>(TIMELINE_SCOPES))
                .grow(1.0)
                .min_h(0.0)
                // Out to the centre's edges, under a hairline (`-mx-(--panel-inset) border-t`).
                .mx(-theme::px(Token::PanelInset))
                .border_sides([hairline(), 0.0, 0.0, 0.0], theme::c(Token::Hairline))
                // A CSS border takes its line of layout; Rune's draws over the box.
                .pt(hairline())
                .child(header_view::<S>(t))
                .child(body_view::<S>(t)),
        )
        .children(no_date_panel_view::<S>(t))
        .child(drag_capture_view::<S>(t))
}

/// The grid under the rows, for the visible days: weekends, then the day (week) and month lines.
fn grid(t: &TasksUi) -> Vec<El> {
    let g = t.timeline.grid_paint();
    let weekend = theme::c(Token::TimelineWeekend);
    let mut out: Vec<El> = g
        .weekends
        .iter()
        .map(|x| {
            rune::el()
                .pin(Some(*x as f32), Some(0.0), None, Some(0.0))
                .w(g.weekend_w as f32)
                .fill(weekend)
        })
        .collect();
    out.extend(g.lines.iter().map(|(x, strong)| {
        let tone = if *strong {
            Token::TimelineGridStrong
        } else {
            Token::TimelineGrid
        };
        rune::el()
            .pin(Some(*x as f32), Some(0.0), None, Some(0.0))
            .w(hairline())
            .fill(theme::c(tone))
    }));
    out
}

/// A horizontal wheel (or ⇧ wheel) scrolls the track; a vertical one is the rows'.
fn track_wheel<S: TasksHost>(s: &mut S, e: WheelEvent, _: &mut Tx) -> bool {
    let dx = if e.dx.abs() > e.dy.abs() {
        e.dx
    } else if e.mods.shift {
        e.dy
    } else {
        return false;
    };
    let dx = f64::from(dx);
    on::<S>(move |t| {
        let x = t.timeline.scroll_left() - dx;
        t.timeline.set_scroll_left(x);
    })(s);
    true
}

/// The rows: the grid, today's line, the dependency lines and one lazy row per item.
pub fn body_view<S: TasksHost>(t: &TasksUi) -> El {
    let tl = &t.timeline;
    let name_w = name_width(tl);
    let items = if tl.dragging().is_some() {
        Rc::new(tl.drawn_rows())
    } else {
        tl.rows_rc()
    };
    let lines = tl.dependency_lines(&t.ctx, f64::from(theme::px(Token::IconXs)));
    let cx = Rc::new(RowsCx {
        items: items.clone(),
        picks: Rc::new(tl.picks(&t.ctx)),
        range: tl.range(),
        dw: tl.day_width(),
        scroll: tl.scroll_left(),
        names: tl.name_column_shown(),
        name_w,
        people: Rc::new((*t.ctx.people).clone()),
        deps: Rc::new(dep_parts(&lines)),
    });
    let (keys, heights) = (items.clone(), items.clone());
    let reveal = tl.scroll_to().map(|(k, _)| format!("timeline-row-{k}"));
    let rows = VirtualStack::<S>::new(
        "timeline-rows",
        items.len(),
        theme::px(Token::RowH),
        move |_, i| Cow::Owned(format!("timeline-row-{}", keys[i].key)),
        move |_, i| row_el::<S>(&cx, i),
    )
    .heights(move |_, i| Some(row_height(&heights[i])), None)
    .reveal(reveal)
    .overscan(OVERSCAN.0, OVERSCAN.1)
    // The rows run to the centre's edge: the web's scroller reserves no gutter.
    .overlay_bar()
    .build();
    let today = rune::el()
        .key("timeline-today")
        .label("Today")
        .pin(
            Some(tl.today_x(&t.ctx) as f32 - hairline() / 2.0),
            Some(0.0),
            None,
            Some(0.0),
        )
        .w(hairline())
        .fill(theme::c(Token::Primary));
    let track = rune::el()
        .key("timeline-track")
        .label("Track")
        .pin(Some(name_w), Some(0.0), Some(0.0), Some(0.0))
        .clip_soft(0.0)
        .on_layout_tx(|s: &mut S, r: [f32; 4], tx: &mut Tx| {
            let b = Bounds::new(r[0], r[1], r[2], r[3]);
            crate::ui::write_if(
                &mut s.tasks().timeline,
                |tl| tl.track_rect != Some(b),
                |tl| tl.set_track_rect(b),
            );
            tx.live_only();
        })
        .children(grid(t))
        .child(today);
    // Below the last row the name column runs on (its surface, its edge).
    let names = tl.name_column_shown().then(|| {
        rune::el()
            .pin(Some(0.0), Some(0.0), None, Some(0.0))
            .w(name_w)
            .fill(theme::c(Token::Card))
            .border_sides([0.0, hairline(), 0.0, 0.0], theme::c(Token::Hairline))
    });
    rune::col()
        .key("timeline-body")
        .grow(1.0)
        .min_h(0.0)
        .w_full()
        .on_wheel(track_wheel::<S>)
        .child(track)
        .children(names)
        .child(rune::col().w_full().h_full().min_h(0.0).child(rows))
        // The header's edge (`shadow-[0_1px_0_var(--hairline)]`), over the first row.
        .child(
            rune::el()
                .pin(Some(0.0), Some(0.0), Some(0.0), None)
                .h(hairline())
                .fill(theme::c(Token::Hairline)),
        )
}

/// The no-date panel: each task a press away from a drag (`TimelineGrab::Undated`).
pub fn no_date_panel_view<S: TasksHost>(t: &TasksUi) -> Option<El> {
    let tl = &t.timeline;
    if !tl.no_date_open() || tl.undated().is_empty() {
        return None;
    }
    let rows: Vec<El> = tl
        .undated()
        .iter()
        .map(|(id, title)| {
            let grab = TimelineGrab::Undated {
                task_id: id.clone(),
            };
            rune::row()
                .key(format!("timeline-undated-{id}"))
                .label(title.clone())
                .py(sp(1.0))
                .on_drag(super::marks::grab_drag::<S>(grab))
                .child(text::styled(
                    title.clone(),
                    text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
                    Token::Foreground,
                ))
        })
        .collect();
    Some(
        rune::col()
            .key("timeline-no-date-panel")
            .label("No date")
            .w_full()
            .max_h(sp(60.0))
            .scroll(ScrollSpec {
                stick_bottom: false,
            })
            .padding(sp(2.0))
            .border_sides([hairline(), 0.0, 0.0, 0.0], theme::c(Token::Border))
            .children(rows),
    )
}

/// The drag's pointer: Rune's `on_drag` holds the pointer on the pressed mark, band or no-date
/// task until the release (Escape cancels it), so no layer over the window is needed (the old
/// GPUI `drag_capture`); this marks the drag for a reader and for tests while one is active.
pub fn drag_capture_view<S: TasksHost>(t: &TasksUi) -> El {
    match t.timeline.dragging() {
        Some(_) => rune::el()
            .key("timeline-drag-capture")
            .label("Moving on the timeline"),
        None => rune::el(),
    }
}
