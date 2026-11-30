//! The Timeline's drawn parts (NT-46; `timeline-row.tsx`, `timeline-marks.tsx`, `timeline-header.tsx`,
//! `timeline-toolbar.tsx`, `timeline-no-date-panel.tsx`): the toolbar, the two-tier header, the
//! rows (a name cell and a track cell whose grid and bands are painted on a `canvas`), the today
//! line and the no-date panel.
//!
//! The traps this file exists for:
//!   - **Marks are elements, the grid is paint**: a mark is findable (`timeline-mark-<taskId>`) and
//!     clickable, while lines and bands cost one canvas per row.
//!   - **Lines are worked out once per frame**, for the visible days only, and shared by every row.

use std::rc::Rc;

use moduo_tasks_core::timeline::{
    bottom_tier, grid_unit, strong_lines, top_tier, week_start_of, x_of_day, DayWindow, GridUnit,
    HeaderCell, PointKind,
};
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{
    bounds, canvas, div, fill, point, prelude::*, size, AnyElement, Bounds, Context, Hsla,
    MouseButton, Pixels, SharedString, WeakEntity,
};
use moduo_ui::primitives::VirtualStack;
use moduo_ui::space::sp;
use moduo_ui::theme;

use crate::timeline_drag::TimelineGrab;
use crate::timeline_view::{SpanTarget, TimelineItem, TimelineItemKind, TimelineView};

fn pxf(x: f64) -> Pixels {
    Pixels::from(x as f32)
}

/// What every row's canvas paints: line xs (on the track) and colours.
struct Paint {
    lines: Vec<(f32, bool)>,
    line: Hsla,
    strong: Hsla,
    band: Hsla,
    hair: Pixels,
}

impl TimelineView {
    pub(crate) fn toolbar(&self, cx: &mut Context<Self>) -> AnyElement {
        let fg = theme::color(cx, Token::Foreground);
        let muted = theme::color(cx, Token::MutedForeground);
        let border = theme::color(cx, Token::Border);
        let zoom = self.zoom.label();
        let button = |id: &'static str, label: String| {
            findable(div().id(id).aria_label(SharedString::from(label.clone())))
                .cursor_pointer()
                .px(sp(2.))
                .text_color(muted)
                .child(label)
        };
        div()
            .flex()
            .items_center()
            .gap(sp(2.))
            .px(sp(2.))
            .h(theme::px(cx, Token::CtrlH))
            .border_b(theme::px(cx, Token::Hairline))
            .border_color(border)
            .child(
                button("timeline-today-button", "Today".into()).on_click(cx.listener(
                    |v, _, w, cx| {
                        let tw = v.track_w(w);
                        v.scroll_to_today(tw);
                        cx.notify();
                    },
                )),
            )
            .child(
                button("timeline-zoom-out", "−".into()).on_click(cx.listener(|v, _, _, cx| {
                    v.step(1);
                    cx.notify();
                })),
            )
            .child(
                findable(
                    div()
                        .id("timeline-zoom")
                        .aria_label(SharedString::from(zoom)),
                )
                .text_color(fg)
                .child(zoom),
            )
            .child(
                button("timeline-zoom-in", "+".into()).on_click(cx.listener(|v, _, _, cx| {
                    v.step(-1);
                    cx.notify();
                })),
            )
            .child(div().flex_1())
            .children((!self.undated.is_empty()).then(|| {
                button(
                    "timeline-no-date",
                    format!("No date · {}", self.undated.len()),
                )
                .on_click(cx.listener(|v, _, _, cx| {
                    v.no_date_open = !v.no_date_open;
                    cx.notify();
                }))
            }))
            .into_any_element()
    }

    fn tier(&self, cells: Vec<HeaderCell>, id: &str, cx: &mut Context<Self>) -> AnyElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let fg = theme::color(cx, Token::Foreground);
        let dw = self.day_width();
        let (range, scroll) = (self.range, self.scroll_left);
        div()
            .id(SharedString::from(id.to_string()))
            .relative()
            .h(theme::px(cx, Token::RowH))
            .overflow_hidden()
            .text_size(theme::px(cx, Token::TextXs))
            .children(cells.into_iter().map(|c| {
                let x = x_of_day(range, dw, c.start) - scroll;
                let w = (c.end - c.start + 1) as f64 * dw;
                div()
                    .absolute()
                    .top_0()
                    .left(pxf(x))
                    .w(pxf(w))
                    .h_full()
                    .px(sp(1.))
                    .overflow_hidden()
                    .text_color(if c.today { fg } else { muted })
                    .child(c.label)
            }))
            .into_any_element()
    }

    pub(crate) fn header(&self, track_w: f64, cx: &mut Context<Self>) -> AnyElement {
        let window = self.window_days(track_w);
        let today = self.today();
        let top = top_tier(self.zoom, window, today);
        let bottom = bottom_tier(self.zoom, window, today, 1);
        let border = theme::color(cx, Token::Border);
        let width = self.track_width.clone();
        let measure = canvas(
            move |b, window, _| {
                let w = f32::from(b.size.width);
                if w != width.get() {
                    width.set(w);
                    window.refresh();
                }
            },
            |_, _, _, _| {},
        )
        .absolute()
        .inset_0()
        .size_full();
        let top = self.tier(top, "timeline-tier-top", cx);
        let bottom = self.tier(bottom, "timeline-tier-bottom", cx);
        div()
            .flex()
            .flex_none()
            .border_b(theme::px(cx, Token::Hairline))
            .border_color(border)
            .children(self.names_shown.then(|| {
                findable(div().id("timeline-names").aria_label("Name"))
                    .w(self.name_width())
                    .flex_none()
            }))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .relative()
                    .flex()
                    .flex_col()
                    .child(measure)
                    .child(top)
                    .child(bottom),
            )
            .into_any_element()
    }

    fn paint(&self, window: DayWindow, cx: &mut Context<Self>) -> Rc<Paint> {
        let dw = self.day_width();
        let x = |d: i64| (x_of_day(self.range, dw, d) - self.scroll_left) as f32;
        let strong = strong_lines(self.zoom, window);
        let mut lines: Vec<(f32, bool)> = strong.iter().map(|d| (x(*d), true)).collect();
        match grid_unit(self.zoom) {
            GridUnit::Day => lines.extend((window.from..=window.to).map(|d| (x(d), false))),
            GridUnit::Week => {
                let mut d = week_start_of(window.from, 1);
                while d <= window.to {
                    lines.push((x(d), false));
                    d += 7;
                }
            }
            GridUnit::Month => {}
        }
        Rc::new(Paint {
            lines,
            line: theme::color(cx, Token::Muted),
            strong: theme::color(cx, Token::Border),
            band: theme::color(cx, Token::StateSelected),
            hair: theme::px(cx, Token::Hairline),
        })
    }

    pub(crate) fn body(&self, track_w: f64, cx: &mut Context<Self>) -> AnyElement {
        let window = self.window_days(track_w);
        let paint = self.paint(window, cx);
        let me = cx.entity().downgrade();
        // Marks and bands are drawn where a drag in progress has them (the store moves them later).
        let items: Vec<TimelineItem> = self
            .items
            .iter()
            .map(|it| {
                let mut it = it.clone();
                if let (Some(pt), Some(id)) = (it.point.as_mut(), it.task_id.as_ref()) {
                    pt.day = self.preview_day(id, pt.day);
                }
                if it.target.is_some() {
                    it.band = it.band.map(|b| self.preview_span(it.target.as_ref(), b));
                }
                it
            })
            .collect();
        let items = Rc::new(items);
        let rects = self.mark_rects.clone();
        let keys = items.clone();
        let built = self.built.clone();
        let row_h = theme::px(cx, Token::RowH);
        let fg = theme::color(cx, Token::Foreground);
        let muted = theme::color(cx, Token::MutedForeground);
        let primary = theme::color(cx, Token::Primary);
        let late = theme::color(cx, Token::Destructive);
        let selected_bg = theme::color(cx, Token::StateSelected);
        let active_bg = theme::color(cx, Token::StateActive);
        let name_w = self.name_width();
        let names = self.names_shown;
        let cursor = self.cursor.clone();
        let selected = self.selected.clone();
        let (range, dw, scroll) = (self.range, self.day_width(), self.scroll_left);
        let mark = sp(3.);
        let stack = VirtualStack::new("timeline-rows", items.len(), move |i, _, _, _| {
            built.set(built.get() + 1);
            let it: &TimelineItem = &items[i];
            let key = it.key.clone();
            let on = cursor.as_deref() == Some(it.key.as_str());
            let picked = it.task_id.as_ref().is_some_and(|t| selected.contains(t));
            let x = |d: i64| (x_of_day(range, dw, d) - scroll) as f32;
            let center = |d: i64| x(d) + (dw as f32) / 2.;
            let band = it
                .band
                .filter(|_| it.target.is_none())
                .map(|b| (x(b.start), x(b.end + 1)));
            let editable = it.band.zip(it.target.clone()).map(|(span, target)| {
                band_element(
                    span,
                    target,
                    (x(span.start), x(span.end + 1)),
                    row_h,
                    paint.band,
                    &me,
                )
            });
            let p = paint.clone();
            let grid = canvas(
                |_, _, _| {},
                move |b, _, window, _| {
                    for (lx, strong) in &p.lines {
                        let at = point(b.origin.x + Pixels::from(*lx), b.origin.y);
                        let c = if *strong { p.strong } else { p.line };
                        window.paint_quad(fill(bounds(at, size(p.hair, b.size.height)), c));
                    }
                    if let Some((a, z)) = band {
                        let h = b.size.height / 3.;
                        let at = point(b.origin.x + Pixels::from(a), b.origin.y + h);
                        window.paint_quad(fill(bounds(at, size(Pixels::from(z - a), h)), p.band));
                    }
                },
            )
            .absolute()
            .inset_0()
            .size_full();
            let marks = it
                .point
                .map(|pt| (pt, it.task_id.clone()))
                .into_iter()
                .filter_map(|(pt, id)| id.map(|id| (pt, id)))
                .map(|(pt, id)| {
                    let (pm, cm, rects) = (me.clone(), me.clone(), rects.clone());
                    let (pid, cid) = (id.clone(), id.clone());
                    let c = if pt.late {
                        late
                    } else if pt.closed {
                        muted
                    } else {
                        primary
                    };
                    let m = findable(
                        div()
                            .id(SharedString::from(format!("timeline-mark-{id}")))
                            .aria_label(SharedString::from(
                                moduo_tasks_core::timeline::key_of_day(pt.day),
                            )),
                    )
                    .absolute()
                    .top(row_h / 2. - mark / 2.)
                    .left(Pixels::from(center(pt.day)) - mark / 2.)
                    .size(mark)
                    .rounded_full()
                    .child(mark_measure(&rects, id.clone()))
                    .on_mouse_down(MouseButton::Left, move |e, _, cx| {
                        let grab = TimelineGrab::Point {
                            task_id: pid.clone(),
                            day: pt.day,
                        };
                        pm.update(cx, |v, cx| v.press(grab, e, cx)).ok();
                    })
                    .on_click(move |_, w, cx| {
                        cx.stop_propagation();
                        let id = cid.clone();
                        cm.update(cx, |v, cx| v.click_mark(id, w, cx)).ok();
                    });
                    match pt.kind {
                        PointKind::Due => m.bg(c),
                        PointKind::Session => m.border(theme_hair(mark)).border_color(c),
                    }
                });
            let milestone = it.milestone.map(|d| {
                div()
                    .absolute()
                    .top(row_h / 2. - mark / 2.)
                    .left(Pixels::from(center(d)) - mark / 2.)
                    .size(mark)
                    .bg(muted)
            });
            let me = me.clone();
            let strong = matches!(
                it.kind,
                TimelineItemKind::Group | TimelineItemKind::Area | TimelineItemKind::Project
            );
            let glyph = it.foldable.then_some(if it.folded { "▸" } else { "▾" });
            findable(
                div()
                    .id(SharedString::from(format!("timeline-row-{}", it.key)))
                    .aria_label(SharedString::from(it.label.clone())),
            )
            .flex()
            .h(row_h)
            .when(on, |d| d.bg(active_bg))
            .when(picked && !on, |d| d.bg(selected_bg))
            .on_click(move |_, w, cx| {
                let key = key.clone();
                me.update(cx, |v, cx| v.click_row(key, w, cx)).ok();
            })
            .children(names.then(|| {
                div()
                    .w(name_w)
                    .flex_none()
                    .flex()
                    .items_center()
                    .gap(sp(1.))
                    .pl(sp(2.) + sp(4.) * it.depth as f32)
                    .overflow_hidden()
                    .text_color(if strong { fg } else { muted })
                    .children(glyph)
                    .child(it.label.clone())
            }))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .h_full()
                    .relative()
                    .overflow_hidden()
                    .child(grid)
                    .children(editable)
                    .children(marks)
                    .children(milestone),
            )
            .into_any_element()
        })
        .key(move |i| SharedString::from(keys[i].key.clone()))
        .estimate(move |_| row_h)
        .scroll_to(self.scroll_to.clone());
        let today_x = self.x_on_track(self.today());
        let today_c = theme::color(cx, Token::Destructive);
        let hair = theme::px(cx, Token::Hairline);
        div()
            .flex_1()
            .min_h_0()
            .relative()
            .child(div().size_full().child(stack))
            .child(
                findable(div().id("timeline-track").aria_label("Track"))
                    .absolute()
                    .top_0()
                    .bottom_0()
                    .right_0()
                    .left(name_w)
                    .overflow_hidden()
                    .child(self.track_measure())
                    .child(self.deps_layer(cx))
                    .child(
                        findable(div().id("timeline-today").aria_label("Today"))
                            .absolute()
                            .top_0()
                            .bottom_0()
                            .left(pxf(today_x) - hair)
                            .w(hair * 2.)
                            .bg(today_c),
                    ),
            )
            .into_any_element()
    }

    pub(crate) fn no_date_panel(&self, cx: &mut Context<Self>) -> Option<AnyElement> {
        if !self.no_date_open || self.undated.is_empty() {
            return None;
        }
        let fg = theme::color(cx, Token::Foreground);
        let border = theme::color(cx, Token::Border);
        Some(
            findable(div().id("timeline-no-date-panel").aria_label("No date"))
                .flex()
                .flex_col()
                .max_h(sp(60.))
                .overflow_y_scroll()
                .border_t(theme::px(cx, Token::Hairline))
                .border_color(border)
                .p(sp(2.))
                .text_color(fg)
                .children(self.undated.iter().map(|(id, title)| {
                    findable(
                        div()
                            .id(SharedString::from(format!("timeline-undated-{id}")))
                            .aria_label(SharedString::from(title.clone())),
                    )
                    .py(sp(1.))
                    .on_mouse_down(MouseButton::Left, {
                        let id = id.clone();
                        cx.listener(move |v, e, _, cx| {
                            v.press(
                                TimelineGrab::Undated {
                                    task_id: id.clone(),
                                },
                                e,
                                cx,
                            )
                        })
                    })
                    .child(title.clone())
                }))
                .into_any_element(),
        )
    }
}

/// A hollow mark's ring: a quarter of its size, at least a hairline.
fn theme_hair(mark: Pixels) -> Pixels {
    mark / 4.
}

/// Records a mark's bounds while painting (the dependency lines read them).
fn mark_measure(
    rects: &Rc<std::cell::RefCell<std::collections::HashMap<String, Bounds<Pixels>>>>,
    id: String,
) -> AnyElement {
    let rects = rects.clone();
    canvas(
        move |b, _, _| {
            rects.borrow_mut().insert(id.clone(), b);
        },
        |_, _, _, _| {},
    )
    .absolute()
    .inset_0()
    .size_full()
    .into_any_element()
}

/// An editable band (a section's dates, a project's bar): its body moves it, its ends resize it.
fn band_element(
    span: moduo_tasks_core::timeline::DaySpan,
    target: SpanTarget,
    (a, z): (f32, f32),
    row_h: Pixels,
    color: Hsla,
    me: &WeakEntity<TimelineView>,
) -> AnyElement {
    use moduo_tasks_core::timeline::drag::SpanEdge;
    let name = match &target {
        SpanTarget::Project(id) => format!("timeline-band-project-{id}"),
        SpanTarget::Section(id) => format!("timeline-band-section-{id}"),
    };
    let grip = |edge: SpanEdge, suffix: &str| {
        let me = me.clone();
        let target = target.clone();
        let el = findable(div().id(SharedString::from(format!("{name}-{suffix}"))))
            .absolute()
            .top_0()
            .h_full()
            .w(sp(1.5))
            .cursor_col_resize();
        let el = if edge == SpanEdge::Start {
            el.left_0()
        } else {
            el.right_0()
        };
        el.on_mouse_down(MouseButton::Left, move |e, _, cx| {
            let grab = TimelineGrab::Band {
                target: target.clone(),
                span,
                edge,
            };
            me.update(cx, |v, cx| v.press(grab, e, cx)).ok();
        })
    };
    let start = grip(SpanEdge::Start, "start");
    let end = grip(SpanEdge::End, "end");
    let body = me.clone();
    findable(
        div()
            .id(SharedString::from(name.clone()))
            .aria_label(SharedString::from(name.clone())),
    )
    .absolute()
    .top(row_h / 3.)
    .h(row_h / 3.)
    .left(Pixels::from(a))
    .w(Pixels::from(z - a))
    .bg(color)
    .cursor_grab()
    .on_mouse_down(MouseButton::Left, move |e, _, cx| {
        let grab = TimelineGrab::Band {
            target: target.clone(),
            span,
            edge: SpanEdge::Move,
        };
        body.update(cx, |v, cx| v.press(grab, e, cx)).ok();
    })
    .child(start)
    .child(end)
    .into_any_element()
}
