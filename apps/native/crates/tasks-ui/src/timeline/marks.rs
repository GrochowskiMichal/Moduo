//! One Timeline row as drawn (`timeline-row.tsx` :208-513, `timeline-marks.tsx`; old
//! `timeline_track.rs` the stack's row, `name_cell`, `band_element`): the sticky name cell (its
//! fold chevron, a project's dot, the name, a task's face), then the track cell with the task's
//! section band, an editable band (a section's dates, a project's bar), the point and the
//! milestone, and the parts of the dependency lines that cross the row.
//!
//! Everything a row reads is captured in [`RowsCx`] once per view pass, so the body's lazy rows
//! build a row from it alone. Keys: `timeline-row-<key>` (its face `-face`),
//! `timeline-mark-<taskId>`, `timeline-band-{project,section}-<id>` (its grips `-start`, `-end`).

use std::collections::HashMap;
use std::rc::Rc;

use moduo_contracts::vocab::LabelColor;
use moduo_tasks_core::timeline::drag::SpanEdge;
use moduo_tasks_core::timeline::{key_of_day, x_of_day, DaySpan, TimelineRange};
use moduo_tokens::Token;
use moduo_ui::icon::icon_in;
use moduo_ui::primitives::{AssigneeAvatar, AssigneeSize};
use moduo_ui::rune::{self, Color, Cursor, Drag, El, Phase, Shadow, Tx};
use moduo_ui::text::{self, Family};
use moduo_ui::{sp, theme, IconName, IconSize};

use super::header::hairline;
use super::{
    indent_steps, is_header, MarkLook, RowPicks, RowTint, TimelineGrab, TimelineItem,
    TimelineItemKind,
};
use crate::host::{on, TasksHost};
use crate::intent::SpanTarget;

/// Where a dependency line crosses a row: a run along its middle, or a rise at `x`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum DepPart {
    /// From `x0` to `x1` along the row's middle.
    Run { x0: f64, x1: f64 },
    /// Up or down at `x`: from the middle to the bottom, from the top to the middle, or across.
    Rise { x: f64, part: Rise },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Rise {
    Below,
    Above,
    Through,
}

/// What every row of a view pass shares (captured by the body's lazy rows).
#[derive(Clone)]
pub struct RowsCx {
    pub items: Rc<Vec<TimelineItem>>,
    pub picks: Rc<RowPicks>,
    pub range: TimelineRange,
    pub dw: f64,
    pub scroll: f64,
    pub names: bool,
    pub name_w: f32,
    pub people: Rc<HashMap<String, String>>,
    /// The dependency lines' parts, by row index.
    pub deps: Rc<HashMap<usize, Vec<DepPart>>>,
}

impl RowsCx {
    fn x(&self, d: i64) -> f32 {
        (x_of_day(self.range, self.dw, d) - self.scroll) as f32
    }

    fn center(&self, d: i64) -> f32 {
        self.x(d) + (self.dw as f32) / 2.0
    }
}

/// A row's height: `--row-h-sm` for an area, a group or a section, else `--row-h`.
pub fn row_height(it: &TimelineItem) -> f32 {
    theme::px(if is_header(it.kind) {
        Token::RowHSm
    } else {
        Token::RowH
    })
}

/// A project's colour (its dot, its bar's cap).
pub fn hue_color(hue: LabelColor) -> Color {
    theme::c(match hue {
        LabelColor::Blue => Token::BlueBase,
        LabelColor::Green => Token::GreenBase,
        LabelColor::Amber => Token::AmberBase,
        LabelColor::Red => Token::RedBase,
        LabelColor::Violet => Token::VioletBase,
        LabelColor::Teal => Token::TealBase,
        LabelColor::Pink => Token::PinkBase,
        LabelColor::Gray => Token::Neutral400,
    })
}

/// The parts of each dependency line, by the rows they cross: right from the blocker's mark to
/// the middle, down (or up) to the blocked one's row, then right into its mark.
pub fn dep_parts(lines: &[super::DependencyLine]) -> HashMap<usize, Vec<DepPart>> {
    let mut out: HashMap<usize, Vec<DepPart>> = HashMap::new();
    for l in lines {
        let (a, b) = (l.from_row, l.to_row);
        if a == b {
            out.entry(a).or_default().push(DepPart::Run {
                x0: l.from_x,
                x1: l.to_x,
            });
            continue;
        }
        let mid = l.from_x + (l.to_x - l.from_x) / 2.0;
        let down = b > a;
        let (leave, arrive) = if down {
            (Rise::Below, Rise::Above)
        } else {
            (Rise::Above, Rise::Below)
        };
        out.entry(a).or_default().extend([
            DepPart::Run {
                x0: l.from_x,
                x1: mid,
            },
            DepPart::Rise {
                x: mid,
                part: leave,
            },
        ]);
        out.entry(b).or_default().extend([
            DepPart::Rise {
                x: mid,
                part: arrive,
            },
            DepPart::Run {
                x0: mid,
                x1: l.to_x,
            },
        ]);
        for r in a.min(b) + 1..a.max(b) {
            out.entry(r).or_default().push(DepPart::Rise {
                x: mid,
                part: Rise::Through,
            });
        }
    }
    out
}

/// A press that may turn into a drag of `grab`: the model's press, move, release and Escape.
/// `click` runs on a release that didn't drag (a mark's open).
pub(super) fn grab_drag<S: TasksHost>(
    grab: TimelineGrab,
    click: Option<String>,
) -> impl Fn(&mut S, &mut Drag, &mut Tx) + 'static {
    move |s: &mut S, d: &mut Drag, _tx: &mut Tx| {
        let at = {
            let p = d.window_point();
            (p[0], p[1])
        };
        match d.phase {
            Phase::Down => {
                let grab = grab.clone();
                on::<S>(move |t| {
                    let ctx = &t.ctx;
                    t.timeline.press(grab.clone(), at, ctx);
                })(s)
            }
            Phase::Move => on::<S>(move |t| t.timeline.drag_move(at, true))(s),
            Phase::Up if d.cancelled() => on::<S>(|t| {
                t.timeline.cancel_drag();
            })(s),
            Phase::Up => {
                let click = click.clone();
                on::<S>(move |t| {
                    t.timeline.drag_up(at, &mut t.out);
                    // After a drag the click is swallowed (`click_mark` reads it).
                    if let Some(id) = &click {
                        t.timeline.click_mark(id, &mut t.out);
                    }
                })(s)
            }
        }
    }
}

/// A spread ring around a mark (`ring-2 ring-card`, the chosen one's `0 0 0 4px` outline).
fn spread(width: f32, color: Color) -> Shadow {
    Shadow {
        x: 0.0,
        y: 0.0,
        blur: 0.0,
        spread: width,
        color,
        inset: false,
    }
}

/// A task's point (`timeline-marks.tsx`), centred on its day and the row.
fn point_el<S: TasksHost>(cx: &RowsCx, it: &TimelineItem, row_h: f32) -> Option<El> {
    let p = it.point?;
    let id = it.task_id.clone()?;
    let look = cx.picks.look(it)?;
    let m = theme::px(Token::IconXs);
    let (fill, edge) = match look {
        MarkLook::Closed => (Token::Card, Some(Token::SubtleForeground)),
        MarkLook::Session => (Token::Card, Some(Token::MutedForeground)),
        MarkLook::Chosen => (Token::Foreground, None),
        MarkLook::Late => (Token::TimelineLate, None),
        MarkLook::Plain => (Token::MutedForeground, None),
    };
    let mut mark = rune::el()
        .key(format!("timeline-mark-{id}"))
        .label(key_of_day(p.day))
        .absolute(cx.center(p.day) - m / 2.0, row_h / 2.0 - m / 2.0)
        .size(m, m)
        .radius(m / 2.0)
        .fill(theme::c(fill))
        .cursor(Cursor::Grab);
    if let Some(e) = edge {
        mark = mark.border(hairline(), theme::c(e));
    }
    if look == MarkLook::Chosen {
        mark = mark.box_shadow(spread(sp(1.0), theme::c(Token::TimelineOutline)));
    }
    mark = mark.box_shadow(spread(sp(0.5), theme::c(Token::Card)));
    let grab = TimelineGrab::Point {
        task_id: id.clone(),
        day: p.day,
    };
    // A press that never drags reaches no drag phase in Rune, so the open is a press of its own.
    let open = id.clone();
    Some(
        mark.on_drag(grab_drag::<S>(grab, Some(id)))
            .on_press(move |s: &mut S| {
                let open = open.clone();
                on::<S>(move |t| t.timeline.open_mark(&open, &mut t.out))(s)
            }),
    )
}

/// An editable band (a section's dates, a project's bar): its body moves it, its ends resize it.
fn band_el<S: TasksHost>(
    cx: &RowsCx,
    it: &TimelineItem,
    span: DaySpan,
    target: SpanTarget,
    row_h: f32,
) -> El {
    let (a, z) = (cx.x(span.start), cx.x(span.end + 1));
    let project = matches!(target, SpanTarget::Project(_));
    let name = match &target {
        SpanTarget::Project(id) => format!("timeline-band-project-{id}"),
        SpanTarget::Section(id) => format!("timeline-band-section-{id}"),
    };
    let grip = |edge: SpanEdge, suffix: &str| {
        let grab = TimelineGrab::Band {
            target: target.clone(),
            span,
            edge,
        };
        let (left, right) = if edge == SpanEdge::Start {
            (Some(0.0), None)
        } else {
            (None, Some(0.0))
        };
        rune::el()
            .key(format!("{name}-{suffix}"))
            .pin(left, Some(0.0), right, Some(0.0))
            .w(sp(1.5))
            .cursor(Cursor::ResizeColumn)
            .on_drag(grab_drag::<S>(grab, None))
    };
    let body = TimelineGrab::Band {
        target: target.clone(),
        span,
        edge: SpanEdge::Move,
    };
    let mut band = rune::el()
        .key(name.clone())
        .label(name.clone())
        .cursor(Cursor::Grab);
    band = if !project {
        band.absolute(a, row_h / 3.0)
            .size(z - a, row_h / 3.0)
            .fill(theme::c(Token::TimelineBand))
    } else {
        // `ProjectBarMark`: --ctrl-h-xs tall, an outline over the faintest fill unless both
        // dates are set, the project's hue as a 3 px cap and the done share as a 2 px line.
        let bar_h = theme::px(Token::CtrlHXs);
        let b = band
            .absolute(a, (row_h - bar_h) / 2.0)
            .size((z - a).max(sp(1.0)), bar_h)
            .radius(theme::px(Token::RadiusSm))
            .clip_rounded(theme::px(Token::RadiusSm));
        let b = if it.solid {
            b.fill(theme::c(Token::TimelineBar))
        } else {
            b.fill(theme::c(Token::TimelineBand))
                .border(hairline(), theme::c(Token::TimelineOutline))
        };
        let cap = it.hue.map(|h| {
            rune::el()
                .pin(Some(0.0), Some(0.0), None, Some(0.0))
                .w(sp(0.75))
                .fill(hue_color(h))
        });
        let progress = (it.progress > 0.0).then(|| {
            rune::el()
                .pin(Some(0.0), None, None, Some(0.0))
                .h(sp(0.5))
                .w_frac(it.progress)
                .fill(theme::c(Token::TimelineProgress))
        });
        b.children(cap).children(progress)
    };
    band.on_drag(grab_drag::<S>(body, None))
        .child(grip(SpanEdge::Start, "start"))
        .child(grip(SpanEdge::End, "end"))
}

/// The dependency lines' parts that cross this row.
fn dep_els(parts: &[DepPart], row_h: f32) -> Vec<El> {
    let color = theme::c(Token::MutedForeground);
    let hair = hairline();
    let mid = row_h / 2.0;
    parts
        .iter()
        .map(|p| match *p {
            DepPart::Run { x0, x1 } => {
                let (x0, x1) = (x0.min(x1) as f32, x0.max(x1) as f32);
                rune::el()
                    .absolute(x0, mid)
                    .size(x1 - x0 + hair, hair)
                    .fill(color)
            }
            DepPart::Rise { x, part } => {
                let (top, h) = match part {
                    Rise::Below => (mid, row_h - mid),
                    Rise::Above => (0.0, mid + hair),
                    Rise::Through => (0.0, row_h),
                };
                rune::el().absolute(x as f32, top).size(hair, h).fill(color)
            }
        })
        .collect()
}

/// The sticky name cell (`NameCell`): the fold chevron, a project's dot, the name, a task's face
/// at the cell's end (the padding keeps the title clear of it).
fn name_cell(cx: &RowsCx, it: &TimelineItem, row_id: &str) -> El {
    let (size, weight, tone) = match it.kind {
        TimelineItemKind::Area => (
            Token::TextSm,
            Token::FontWeightMedium,
            Token::MutedForeground,
        ),
        TimelineItemKind::Group | TimelineItemKind::Section => {
            (Token::TextSm, Token::FontWeightMedium, Token::Foreground)
        }
        TimelineItemKind::Project => (Token::TextBase, Token::FontWeightMedium, Token::Foreground),
        TimelineItemKind::Task if it.closed => (
            Token::TextSm,
            Token::FontWeightRegular,
            Token::MutedForeground,
        ),
        TimelineItemKind::Task => (Token::TextSm, Token::FontWeightRegular, Token::Foreground),
    };
    let slot = theme::px(Token::IconXs);
    let chevron = matches!(
        it.kind,
        TimelineItemKind::Project | TimelineItemKind::Section
    )
    .then(|| {
        let el = rune::row().size(slot, slot).items_center().justify_center();
        if it.foldable {
            let name = if it.folded {
                IconName::ChevronRight
            } else {
                IconName::ChevronDown
            };
            el.child(icon_in(name, IconSize::Xs, Token::SubtleForeground))
        } else {
            el
        }
    });
    let dot = it
        .hue
        .filter(|_| it.kind == TimelineItemKind::Project)
        .map(|h| {
            rune::el()
                .size(sp(2.0), sp(2.0))
                .radius(sp(1.0))
                .fill(hue_color(h))
        });
    let face = it
        .assignee
        .as_ref()
        .filter(|_| it.kind == TimelineItemKind::Task)
        .map(|uid| {
            let avatar = AssigneeAvatar::new(format!("{row_id}-face")).size(AssigneeSize::Icon);
            let avatar = match cx.people.get(uid).filter(|n| !n.is_empty()) {
                Some(name) => avatar.person(uid.clone(), name.clone(), None),
                None => avatar.unknown(),
            };
            rune::row()
                .pin(None, Some(0.0), Some(sp(3.0) + hairline()), Some(0.0))
                .items_center()
                .child(avatar.build())
        });
    // `pe-3`, plus the face and its gap when there is one.
    let end = if face.is_some() {
        sp(3.0) + hairline() + theme::px(Token::Icon) + sp(2.0)
    } else {
        sp(3.0) + hairline()
    };
    rune::row()
        .w(cx.name_w)
        .h_full()
        .items_center()
        .gap(sp(2.0))
        .clip_soft(0.0)
        .pl(sp(indent_steps(it)))
        .pr(end)
        .border_sides([0.0, hairline(), 0.0, 0.0], theme::c(Token::Hairline))
        .children(chevron)
        .children(dot)
        .child(
            text::styled(
                it.label.clone(),
                text::font(Family::Sans, size, weight),
                tone,
            )
            .truncate(),
        )
        .children(face)
}

/// Row `i` of the body: a press puts the Timeline's cursor there.
pub fn row_el<S: TasksHost>(cx: &RowsCx, i: usize) -> El {
    let it = &cx.items[i];
    let row_id = format!("timeline-row-{}", it.key);
    let row_h = row_height(it);
    let tint = match cx.picks.tint(it) {
        RowTint::Selected => Some(Token::StateSelected),
        RowTint::Active => Some(Token::StateActive),
        RowTint::None => None,
    };
    // A task's section band, painted under its point.
    let task_band = it.band.filter(|_| it.target.is_none()).map(|b| {
        let (a, z) = (cx.x(b.start), cx.x(b.end + 1));
        rune::el()
            .pin(Some(a), Some(0.0), None, Some(0.0))
            .w(z - a)
            .fill(theme::c(Token::TimelineBand))
    });
    let editable = it
        .band
        .zip(it.target.clone())
        .map(|(span, target)| band_el::<S>(cx, it, span, target, row_h));
    let milestone = it.milestone.map(|d| {
        let m = theme::px(Token::IconXs);
        rune::el()
            .absolute(cx.center(d) - m / 2.0, row_h / 2.0 - m / 2.0)
            .size(m, m)
            .fill(theme::c(Token::MutedForeground))
    });
    let deps = cx
        .deps
        .get(&i)
        .map(|p| dep_els(p, row_h))
        .unwrap_or_default();
    let track = rune::el()
        .grow(1.0)
        .min_w(0.0)
        .h_full()
        .clip_soft(0.0)
        .children(task_band)
        .children(deps)
        .children(editable)
        .children(point_el::<S>(cx, it, row_h))
        .children(milestone);
    let key = it.key.clone();
    let mut row = rune::row()
        .key(row_id.clone())
        .label(it.label.clone())
        .w_full()
        .h(row_h)
        .on_press(on::<S>(move |t| t.timeline.click_row(&key, &mut t.out)));
    row = match tint {
        Some(c) => row.fill(theme::c(c)),
        None => row.hover_fill(theme::c(Token::StateHover)),
    };
    row.children(cx.names.then(|| name_cell(cx, it, &row_id)))
        .child(track)
}
