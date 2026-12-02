//! The Timeline's rows (NT-46, NV-14; `timeline-row.tsx` :208-513, `timeline-marks.tsx`,
//! `timeline-canvas-parts.tsx` :20-45, `timeline-no-date-panel.tsx`): one grid painted under every
//! row (day lines, weekends, month lines, today), then rows of a sticky name cell (card, a hairline
//! on its right) and a track cell with the row's marks.
//!
//! The traps this file exists for:
//!   - **Marks are elements, the grid is paint**: a mark is findable (`timeline-mark-<taskId>`) and
//!     clickable, while the grid is one canvas for the whole body, worked out for the visible days.
//!   - **Header rows are shorter**: an area, a group or a section is `--row-h-sm`, the rest `--row-h`,
//!     and the stack's estimate says so, so rows land where React puts them.

use std::rc::Rc;

use moduo_tasks_core::timeline::{
    grid_unit, strong_lines, week_start_of, weekday_of, x_of_day, DayWindow, GridUnit, PointKind,
    TimelineZoom,
};
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{
    bounds, canvas, div, fill, point, prelude::*, size, AnyElement, Bounds, Context, Hsla,
    MouseButton, Pixels, SharedString, WeakEntity,
};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::primitives::{AssigneeAvatar, AssigneeSize, VirtualStack};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

use crate::timeline_drag::TimelineGrab;
use crate::timeline_header::pxf;
use crate::timeline_view::{SpanTarget, TimelineItem, TimelineItemKind, TimelineView};

/// What the body's grid paints: line xs (on the track), weekend xs and colours.
struct Paint {
    lines: Vec<(f32, bool)>,
    weekends: Vec<f32>,
    dw: f32,
    line: Hsla,
    strong: Hsla,
    weekend: Hsla,
    hair: Pixels,
}

/// The colours a row draws with, read once per frame.
#[derive(Clone)]
struct RowLook {
    fg: Hsla,
    muted: Hsla,
    subtle: Hsla,
    card: Hsla,
    hairline: Hsla,
    hair: Pixels,
    selected: Hsla,
    active: Hsla,
    hover: Hsla,
    late: Hsla,
    outline: Hsla,
    band: Hsla,
    bar: Hsla,
    progress: Hsla,
    row_h: Pixels,
    row_h_sm: Pixels,
    mark: Pixels,
    bar_h: Pixels,
    radius: Pixels,
    /// The name column's faces, resolved once per frame (`text::font` reads the token stack).
    sm: Face,
    sm_medium: Face,
    base_medium: Face,
}

/// One resolved font: family, size, weight and leading.
#[derive(Clone)]
pub(crate) struct Face {
    family: SharedString,
    size: Pixels,
    weight: moduo_ui::gpui::FontWeight,
    leading: f32,
}

impl Face {
    pub(crate) fn of(size: Token, weight: Token, cx: &moduo_ui::gpui::App) -> Self {
        let mut probe = text::font(div(), Family::Sans, size, weight, cx);
        let style = probe.text_style().clone();
        Face {
            family: style.font_family.unwrap_or_default(),
            size: match style.font_size {
                Some(moduo_ui::gpui::AbsoluteLength::Pixels(p)) => p,
                _ => Pixels::ZERO,
            },
            weight: style.font_weight.unwrap_or_default(),
            leading: match style.line_height {
                Some(moduo_ui::gpui::DefiniteLength::Fraction(f)) => f,
                _ => 1.,
            },
        }
    }

    pub(crate) fn apply(&self, d: moduo_ui::gpui::Div) -> moduo_ui::gpui::Div {
        d.font_family(self.family.clone())
            .text_size(self.size)
            .font_weight(self.weight)
            .line_height(moduo_ui::gpui::relative(self.leading))
    }
}

fn is_header(kind: TimelineItemKind) -> bool {
    matches!(
        kind,
        TimelineItemKind::Area | TimelineItemKind::Group | TimelineItemKind::Section
    )
}

/// `indentOf`: one step per level; tasks line up with their header's name.
fn indent_of(it: &TimelineItem) -> f32 {
    match it.kind {
        TimelineItemKind::Area => 16.,
        TimelineItemKind::Group => 12.,
        TimelineItemKind::Task => (28. + (it.depth as f32 - 1.) * 16.).max(12.),
        TimelineItemKind::Project | TimelineItemKind::Section => 8. + it.depth as f32 * 16.,
    }
}

impl TimelineView {
    fn paint(&self, window: DayWindow, cx: &mut Context<Self>) -> Rc<Paint> {
        let dw = self.day_width();
        let x = |d: i64| (x_of_day(self.range, dw, d) - self.scroll_left) as f32;
        let mut lines: Vec<(f32, bool)> = Vec::new();
        let mut weekends = Vec::new();
        match grid_unit(self.zoom) {
            GridUnit::Day => {
                for d in window.from..=window.to {
                    lines.push((x(d), false));
                    if weekday_of(d) == 6 && self.zoom != TimelineZoom::Year {
                        weekends.push(x(d));
                    }
                }
                // A Sunday at the left edge still shows its weekend.
                if weekday_of(window.from) == 0 {
                    weekends.push(x(window.from - 1));
                }
            }
            GridUnit::Week => {
                let mut d = week_start_of(window.from, 1);
                while d <= window.to {
                    lines.push((x(d), false));
                    d += 7;
                }
            }
            GridUnit::Month => {}
        }
        lines.extend(
            strong_lines(self.zoom, window)
                .iter()
                .map(|d| (x(*d), true)),
        );
        Rc::new(Paint {
            lines,
            weekends,
            dw: dw as f32,
            line: theme::color(cx, Token::TimelineGrid),
            strong: theme::color(cx, Token::TimelineGridStrong),
            weekend: theme::color(cx, Token::TimelineWeekend),
            hair: crate::timeline_header::hairline(),
        })
    }

    fn look(&self, cx: &mut Context<Self>) -> RowLook {
        let c = |t: Token| theme::color(cx, t);
        RowLook {
            fg: c(Token::Foreground),
            muted: c(Token::MutedForeground),
            subtle: c(Token::SubtleForeground),
            card: c(Token::Card),
            hairline: c(Token::Hairline),
            hair: crate::timeline_header::hairline(),
            selected: c(Token::StateSelected),
            active: c(Token::StateActive),
            hover: c(Token::StateHover),
            late: c(Token::TimelineLate),
            outline: c(Token::TimelineOutline),
            band: c(Token::TimelineBand),
            bar: c(Token::TimelineBar),
            progress: c(Token::TimelineProgress),
            row_h: theme::px(cx, Token::RowH),
            row_h_sm: theme::px(cx, Token::RowHSm),
            mark: theme::px(cx, Token::IconXs),
            bar_h: theme::px(cx, Token::CtrlHXs),
            radius: theme::px(cx, Token::RadiusSm),
            sm: Face::of(Token::TextSm, Token::FontWeightRegular, cx),
            sm_medium: Face::of(Token::TextSm, Token::FontWeightMedium, cx),
            base_medium: Face::of(Token::TextBase, Token::FontWeightMedium, cx),
        }
    }

    pub(crate) fn body(&self, track_w: f64, cx: &mut Context<Self>) -> AnyElement {
        let window = self.window_days(track_w);
        let paint = self.paint(window, cx);
        let look = Rc::new(self.look(cx));
        let lk = look.clone();
        let (est_h, est_h_sm) = (look.row_h, look.row_h_sm);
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
        let heights = items.clone();
        let built = self.built.clone();
        let name_w = self.name_width();
        let names = self.names_shown;
        let cursor = self.cursor.clone();
        let selected = self.selected.clone();
        let current = self.selected_task.clone();
        let people = self.people.clone();
        let (range, dw, scroll) = (self.range, self.day_width(), self.scroll_left);
        let stack = VirtualStack::new("timeline-rows", items.len(), move |i, _, _, cx| {
            let look: &RowLook = &lk;
            built.set(built.get() + 1);
            let it: &TimelineItem = &items[i];
            let key = it.key.clone();
            let row_id = format!("timeline-row-{}", it.key);
            let on = cursor.as_deref() == Some(it.key.as_str());
            let picked = it
                .task_id
                .as_ref()
                .is_some_and(|t| selected.contains(t) || current.as_ref() == Some(t));
            let tint = if picked {
                Some(look.selected)
            } else if on {
                Some(look.active)
            } else {
                None
            };
            let row_h = if is_header(it.kind) {
                look.row_h_sm
            } else {
                look.row_h
            };
            let x = |d: i64| (x_of_day(range, dw, d) - scroll) as f32;
            let center = |d: i64| x(d) + (dw as f32) / 2.;
            let overlay = || div().absolute().inset_0().when_some(tint, |d, c| d.bg(c));
            // A task's section band, painted under its point.
            let band = it
                .band
                .filter(|_| it.target.is_none())
                .map(|b| (x(b.start), x(b.end + 1)));
            let task_band = band.map(|(a, z)| {
                div()
                    .absolute()
                    .top_0()
                    .bottom_0()
                    .left(Pixels::from(a))
                    .w(Pixels::from(z - a))
                    .bg(look.band)
            });
            let editable = it.band.zip(it.target.clone()).map(|(span, target)| {
                band_element(
                    span,
                    target,
                    (x(span.start), x(span.end + 1)),
                    it,
                    look,
                    it.hue.map(|h| h.color(cx)),
                    &me,
                )
            });
            let marks = it
                .point
                .map(|pt| (pt, it.task_id.clone()))
                .into_iter()
                .filter_map(|(pt, id)| id.map(|id| (pt, id)))
                .map(|(pt, id)| {
                    let (pm, cm, rects) = (me.clone(), me.clone(), rects.clone());
                    let (pid, cid) = (id.clone(), id.clone());
                    let m = look.mark;
                    let at = Pixels::from(center(pt.day));
                    let mid = row_h / 2.;
                    let chosen = current.as_ref() == Some(&id) || selected.contains(&id);
                    let mark = findable(
                        div()
                            .id(SharedString::from(format!("timeline-mark-{id}")))
                            .aria_label(SharedString::from(
                                moduo_tasks_core::timeline::key_of_day(pt.day),
                            )),
                    )
                    .absolute()
                    .top(mid - m / 2.)
                    .left(at - m / 2.)
                    .size(m)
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
                    let (bg, edge) = if pt.closed {
                        (look.card, Some(look.subtle))
                    } else if pt.kind == PointKind::Session {
                        (look.card, Some(look.muted))
                    } else if chosen {
                        (look.fg, None)
                    } else if pt.late {
                        (look.late, None)
                    } else {
                        (look.muted, None)
                    };
                    let mark = mark
                        .bg(bg)
                        .when_some(edge, |d, c| d.border(look.hair).border_color(c));
                    // `ring-2 ring-card`; the selected one also `0 0 0 4px var(--timeline-outline)`.
                    // `ring-2 ring-card`; the selected one also `0 0 0 4px var(--timeline-outline)`.
                    // Spread shadows, as the CSS, so a mark stays one element.
                    let ring = |spread: Pixels, color: Hsla| moduo_ui::gpui::BoxShadow {
                        color,
                        offset: point(Pixels::ZERO, Pixels::ZERO),
                        blur_radius: Pixels::ZERO,
                        spread_radius: spread,
                        inset: false,
                    };
                    let mut rings = Vec::with_capacity(2);
                    if chosen {
                        rings.push(ring(sp(1.), look.outline));
                    }
                    rings.push(ring(sp(0.5), look.card));
                    mark.shadow(rings)
                });
            let milestone = it.milestone.map(|d| {
                div()
                    .absolute()
                    .top(row_h / 2. - look.mark / 2.)
                    .left(Pixels::from(center(d)) - look.mark / 2.)
                    .size(look.mark)
                    .bg(look.muted)
            });
            let name = names.then(|| name_cell(it, &row_id, name_w, &people, look, tint, cx));
            let me = me.clone();
            findable(
                div()
                    .id(SharedString::from(row_id.clone()))
                    .aria_label(SharedString::from(it.label.clone())),
            )
            .relative()
            .flex()
            .h(row_h)
            .on_click(move |_, w, cx| {
                let key = key.clone();
                me.update(cx, |v, cx| v.click_row(key, w, cx)).ok();
            })
            .when(tint.is_none(), |d| d.hover(move |s| s.bg(look.hover)))
            .children(name)
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .h_full()
                    .relative()
                    .overflow_hidden()
                    .children(tint.map(|_| overlay()))
                    .children(task_band)
                    .children(editable)
                    .children(marks)
                    .children(milestone),
            )
            .into_any_element()
        })
        .key(move |i| SharedString::from(keys[i].key.clone()))
        .estimate(move |i| {
            if is_header(heights[i].kind) {
                est_h_sm
            } else {
                est_h
            }
        })
        .scroll_to(self.scroll_to.clone());
        let today_x = self.x_on_track(self.today());
        let primary = theme::color(cx, Token::Primary);
        let p = paint.clone();
        let grid = canvas(
            |_, _, _| {},
            move |b, _, window, _| {
                let h = b.size.height;
                for wx in &p.weekends {
                    let at = point(b.origin.x + Pixels::from(*wx), b.origin.y);
                    window.paint_quad(fill(
                        bounds(at, size(Pixels::from(p.dw * 2.), h)),
                        p.weekend,
                    ));
                }
                for (lx, strong) in &p.lines {
                    let at = point(b.origin.x + Pixels::from(*lx), b.origin.y);
                    let c = if *strong { p.strong } else { p.line };
                    window.paint_quad(fill(bounds(at, size(p.hair, h)), c));
                }
            },
        )
        .absolute()
        .inset_0()
        .size_full();
        div()
            .flex_1()
            .min_h_0()
            .relative()
            .child(
                findable(div().id("timeline-track").aria_label("Track"))
                    .absolute()
                    .top_0()
                    .bottom_0()
                    .right_0()
                    .left(name_w)
                    .overflow_hidden()
                    .child(grid)
                    .child(self.track_measure())
                    .child(self.deps_layer(cx))
                    .child(
                        findable(div().id("timeline-today").aria_label("Today"))
                            .absolute()
                            .top_0()
                            .bottom_0()
                            .left(pxf(today_x) - look.hair / 2.)
                            .w(look.hair)
                            .bg(primary),
                    ),
            )
            // Below the last row the name column runs on (its surface, its edge).
            .children(names.then(|| {
                div()
                    .absolute()
                    .top_0()
                    .bottom_0()
                    .left_0()
                    .w(name_w)
                    .bg(look.card)
                    .border_r(look.hair)
                    .border_color(look.hairline)
            }))
            .child(div().size_full().child(stack))
            // The header's edge (`shadow-[0_1px_0_var(--hairline)]`), over the first row.
            .child(
                div()
                    .absolute()
                    .top_0()
                    .left_0()
                    .right_0()
                    .h(look.hair)
                    .bg(look.hairline),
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
                .border_t_1()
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

/// The sticky name cell: its tint, the fold chevron, the name, a task's face (`NameCell`). The name
/// is the cell's own text (no wrapper per row: the Timeline bench counts every element), and a
/// task's face sits at the cell's end, the padding keeping the title clear of it.
fn name_cell(
    it: &TimelineItem,
    row_id: &str,
    name_w: Pixels,
    people: &std::collections::HashMap<String, String>,
    look: &RowLook,
    tint: Option<Hsla>,
    cx: &moduo_ui::gpui::App,
) -> AnyElement {
    let (face, color) = match it.kind {
        TimelineItemKind::Area => (&look.sm_medium, look.muted),
        TimelineItemKind::Group | TimelineItemKind::Section => (&look.sm_medium, look.fg),
        TimelineItemKind::Project => (&look.base_medium, look.fg),
        TimelineItemKind::Task if it.closed => (&look.sm, look.muted),
        TimelineItemKind::Task => (&look.sm, look.fg),
    };
    let chevron = matches!(
        it.kind,
        TimelineItemKind::Project | TimelineItemKind::Section
    )
    .then(|| {
        let slot = div()
            .flex_none()
            .flex()
            .items_center()
            .justify_center()
            .size(look.mark)
            .text_color(look.subtle);
        if it.foldable {
            slot.child(
                Icon::new(if it.folded {
                    IconName::ChevronRight
                } else {
                    IconName::ChevronDown
                })
                .size(IconSize::Xs),
            )
        } else {
            slot
        }
    });
    let dot = it
        .hue
        .filter(|_| it.kind == TimelineItemKind::Project)
        .map(|h| {
            div()
                .flex_none()
                .size(sp(2.))
                .rounded_full()
                .bg(h.color(cx))
        });
    let face_el = it
        .assignee
        .as_ref()
        .filter(|_| it.kind == TimelineItemKind::Task)
        .map(|uid| {
            let avatar = AssigneeAvatar::new(format!("{row_id}-face")).size(AssigneeSize::Icon);
            let avatar = match people.get(uid).filter(|n| !n.is_empty()) {
                Some(name) => avatar.person(uid.clone(), name.clone(), None),
                None => avatar.unknown(),
            };
            div()
                .absolute()
                .top_0()
                .bottom_0()
                .right(sp(3.) + look.hair)
                .flex()
                .items_center()
                .child(avatar)
        });
    // `pe-3`, plus the face and its gap when there is one.
    let end = if face_el.is_some() {
        sp(3.) + look.hair + theme::px(cx, Token::Icon) + sp(2.)
    } else {
        sp(3.) + look.hair
    };
    face.apply(div())
        .relative()
        .w(name_w)
        .flex_none()
        .h_full()
        .flex()
        .items_center()
        .gap(sp(2.))
        .overflow_hidden()
        .whitespace_nowrap()
        .text_ellipsis()
        .text_color(color)
        // The column's card and its hairline are drawn once, under every row (`body`).
        .pl(Pixels::from(indent_of(it)))
        .pr(end)
        .children(tint.map(|c| {
            div()
                .absolute()
                .top_0()
                .bottom_0()
                .left_0()
                .right(look.hair)
                .bg(c)
        }))
        .children(chevron)
        .children(dot)
        .child(it.label.clone())
        .children(face_el)
        .into_any_element()
}

/// An editable band (a section's dates, a project's bar): its body moves it, its ends resize it.
fn band_element(
    span: moduo_tasks_core::timeline::DaySpan,
    target: SpanTarget,
    (a, z): (f32, f32),
    it: &TimelineItem,
    look: &RowLook,
    cap: Option<Hsla>,
    me: &WeakEntity<TimelineView>,
) -> AnyElement {
    let row_h = if is_header(it.kind) {
        look.row_h_sm
    } else {
        look.row_h
    };
    let project = matches!(target, SpanTarget::Project(_));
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
    .left(Pixels::from(a))
    .cursor_grab()
    .map(|el| {
        if !project {
            return el
                .top(row_h / 3.)
                .h(row_h / 3.)
                .w(Pixels::from(z - a))
                .bg(look.band);
        }
        // `ProjectBarMark`: --ctrl-h-xs tall, an outline over the faintest fill unless both dates
        // are set, the project's hue as a 3 px cap and the done share as a 2 px line.
        let el = el
            .top((row_h - look.bar_h) / 2.)
            .h(look.bar_h)
            .w(Pixels::from((z - a).max(4.)))
            .rounded(look.radius)
            .overflow_hidden();
        let el = if it.solid {
            el.bg(look.bar)
        } else {
            el.bg(look.band)
                .border(look.hair)
                .border_color(look.outline)
        };
        el.children(cap.map(|c| {
            div()
                .absolute()
                .top_0()
                .bottom_0()
                .left_0()
                .w(sp(0.75))
                .bg(c)
        }))
        .children((it.progress > 0.).then(|| {
            div()
                .absolute()
                .bottom_0()
                .left_0()
                .h(sp(0.5))
                .w(moduo_ui::gpui::relative(it.progress))
                .bg(look.progress)
        }))
    })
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
