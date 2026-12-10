//! Resizable panels (`resizable.tsx`, react-resizable-panels): a horizontal group whose panels sit
//! `--panel-gap` apart, with a separator in each gap that grabs over 16 px (half over each edge).
//! A drag moves the two panels beside it and stops at their minimums (and maximums); a hidden
//! panel gives its space and its gap back; the sizes are reported once, when a drag ends (never
//! per pointer move).
//!
//! The shell's three panels (left rail, centre, right panel) are one group: the rail and the
//! right panel carry a size, the centre takes what is left. The caller owns the sizes: it keeps a
//! [`PanelGroupState`] in its window state (seeded from the remembered sizes with
//! [`PanelGroupState::with_sizes`]), hands it to [`PanelGroup::new`] with a lens to reach it from
//! a handler, and persists what [`PanelGroup::on_resize`] reports. A collapsed panel
//! (`Panel::visible(false)`) keeps its size in the state, so expanding it brings it back as wide
//! as it was.

use std::collections::HashMap;
use std::rc::Rc;

use moduo_tokens::Token;
use rune::{col, el, row, Color, Cursor, Drag, El, Phase, Tx};

use crate::space::sp;
use crate::theme;

/// The grab area of a separator, whatever the gap (`resizeTargetMinimumSize`, fine pointer).
pub const GRAB: f32 = 16.0; // design-literal: the library's 16 px target, not a design value

/// One panel of a group.
pub struct Panel {
    id: String,
    size: Option<f32>,
    min: f32,
    max: Option<f32>,
    visible: bool,
    children: Vec<El>,
}

impl Panel {
    /// A panel keyed `id` (its element's key; tests and the size map use it too).
    pub fn new(id: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            size: None,
            min: 0.0,
            max: None,
            visible: true,
            children: Vec::new(),
        }
    }

    /// Its starting width; a panel without one takes the space left.
    pub fn size(mut self, size: f32) -> Self {
        self.size = Some(size);
        self
    }

    /// The narrowest a drag makes it.
    pub fn min(mut self, min: f32) -> Self {
        self.min = min;
        self
    }

    /// The widest a drag makes it.
    pub fn max(mut self, max: f32) -> Self {
        self.max = Some(max);
        self
    }

    /// A hidden (collapsed) panel gives its space and its gap back; its size is kept.
    pub fn visible(mut self, visible: bool) -> Self {
        self.visible = visible;
        self
    }

    pub fn child(mut self, child: El) -> Self {
        self.children.push(child);
        self
    }

    pub fn children(mut self, children: impl IntoIterator<Item = El>) -> Self {
        self.children.extend(children);
        self
    }
}

/// One running separator drag: the two panels beside it and where they started.
#[derive(Clone, Debug, PartialEq)]
struct PanelDrag {
    a: String,
    b: String,
    a0: f32,
    b0: f32,
    /// The sizes the drag found (to put back on a cancel).
    before: (Option<f32>, Option<f32>),
    /// Which of the two keep a size (a panel without one stays flexible).
    sized: (bool, bool),
    min: (f32, f32),
    max: (Option<f32>, Option<f32>),
    moved: bool,
}

/// What a group keeps between frames: the widths a drag (or the caller) set, the measured ones,
/// and the drag in flight. Keep one in the window state per group.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct PanelGroupState {
    sizes: HashMap<String, f32>,
    widths: HashMap<String, f32>,
    drag: Option<PanelDrag>,
}

impl PanelGroupState {
    pub fn new() -> Self {
        Self::default()
    }

    /// Starts from remembered sizes (`(panel id, width)`), as the caller persisted them.
    pub fn with_sizes<K: Into<String>>(sizes: impl IntoIterator<Item = (K, f32)>) -> Self {
        Self {
            sizes: sizes.into_iter().map(|(k, w)| (k.into(), w)).collect(),
            ..Self::default()
        }
    }

    /// The width a drag or the caller set for a panel, if any.
    pub fn size(&self, id: &str) -> Option<f32> {
        self.sizes.get(id).copied()
    }

    /// Sets a panel's width (a reset, a restored layout).
    pub fn set_size(&mut self, id: impl Into<String>, width: f32) {
        self.sizes.insert(id.into(), width);
    }

    /// Forgets a panel's width: it goes back to its default.
    pub fn clear_size(&mut self, id: &str) {
        self.sizes.remove(id);
    }

    /// The width a panel was last laid out at.
    pub fn measured(&self, id: &str) -> Option<f32> {
        self.widths.get(id).copied()
    }

    /// A separator is being dragged.
    pub fn dragging(&self) -> bool {
        self.drag.is_some()
    }
}

type Lens<S> = Rc<dyn for<'a> Fn(&'a mut S) -> &'a mut PanelGroupState>;
type OnResize<S> = Rc<dyn Fn(&mut S, &[f32])>;

/// A horizontal group of resizable panels (`ResizablePanelGroup`). Separators are keyed
/// `<id>-sep-<i>`, their grab areas `<id>-sep-<i>-hit`.
pub struct PanelGroup<S> {
    id: String,
    state: PanelGroupState,
    lens: Lens<S>,
    panels: Vec<Panel>,
    on_resize: Option<OnResize<S>>,
}

impl<S: 'static> PanelGroup<S> {
    /// `state` is the group's state as the view reads it; `lens` finds it again from a handler.
    pub fn new(
        id: impl Into<String>,
        state: &PanelGroupState,
        lens: impl for<'a> Fn(&'a mut S) -> &'a mut PanelGroupState + 'static,
    ) -> Self {
        Self {
            id: id.into(),
            state: state.clone(),
            lens: Rc::new(lens),
            panels: Vec::new(),
            on_resize: None,
        }
    }

    pub fn panel(mut self, panel: Panel) -> Self {
        self.panels.push(panel);
        self
    }

    /// The visible panels' widths, in order, once per drag end (never per pointer move).
    pub fn on_resize(mut self, f: impl Fn(&mut S, &[f32]) + 'static) -> Self {
        self.on_resize = Some(Rc::new(f));
        self
    }

    pub fn build(self) -> El {
        let gap = theme::px(Token::PanelGap);
        let visible: Vec<Panel> = self.panels.into_iter().filter(|p| p.visible).collect();
        let order: Rc<Vec<(String, Option<f32>)>> =
            Rc::new(visible.iter().map(|p| (p.id.clone(), p.size)).collect());
        let limits: Vec<(f32, Option<f32>)> = visible.iter().map(|p| (p.min, p.max)).collect();
        let dragging = self.state.drag.as_ref().map(|d| d.a.clone());
        let count = visible.len();
        let mut group = row().key(self.id.clone()).w_full().h_full().min_h(0.0);
        for (i, panel) in visible.into_iter().enumerate() {
            let size = self.state.sizes.get(&panel.id).copied().or(panel.size);
            let lens = self.lens.clone();
            let pid = panel.id.clone();
            let mut el = col()
                .key(panel.id.clone())
                .h_full()
                .min_h(0.0)
                .min_w(panel.min)
                .clip_soft(0.0)
                .on_layout(move |s: &mut S, r: [f32; 4]| {
                    lens(s).widths.insert(pid.clone(), r[2]);
                })
                .children(panel.children);
            if let Some(max) = panel.max {
                el = el.max_w(max);
            }
            el = match size {
                Some(w) => el.w(w),
                None => el.grow(1.0),
            };
            group = group.child(el);
            if i + 1 < count {
                let (a, b) = (order[i].0.clone(), order[i + 1].0.clone());
                let active = dragging.as_ref() == Some(&a);
                group = group.child(separator(
                    &self.id,
                    i,
                    gap,
                    active,
                    SepCtx {
                        a,
                        b,
                        limits: (limits[i], limits[i + 1]),
                        sized: (order[i].1.is_some(), order[i + 1].1.is_some()),
                        lens: self.lens.clone(),
                        order: order.clone(),
                        on_resize: self.on_resize.clone(),
                    },
                ));
            }
        }
        group
    }
}

struct SepCtx<S> {
    a: String,
    b: String,
    limits: ((f32, Option<f32>), (f32, Option<f32>)),
    sized: (bool, bool),
    lens: Lens<S>,
    order: Rc<Vec<(String, Option<f32>)>>,
    on_resize: Option<OnResize<S>>,
}

/// The separator in a gap: a hairline that shows on hover (and in the accent while dragged), and
/// a 16 px grab area centred on the gap, reaching over both panels' edges.
fn separator<S: 'static>(id: &str, i: usize, gap: f32, active: bool, ctx: SepCtx<S>) -> El {
    let key = format!("{id}-sep-{i}");
    let line = el()
        .pin(Some(gap / 2.0), Some(sp(2.0)), None, Some(sp(2.0)))
        .w(1.0) // design-literal: a hairline
        .fill(if active {
            theme::c(Token::Primary)
        } else {
            Color::default()
        });
    let line = if active {
        line
    } else {
        line.group_fill(theme::c(Token::Border))
    };
    let hit = el()
        .key(format!("{key}-hit"))
        .pin(Some((gap - GRAB) / 2.0), Some(0.0), None, Some(0.0))
        .w(GRAB)
        .cursor(Cursor::ResizeColumn)
        .role("separator")
        .label("Resize")
        .on_drag(move |s: &mut S, d: &mut Drag, _tx: &mut Tx| drag(&ctx, s, d));
    el().key(key)
        .w(gap)
        .h_full()
        .paint_order(1)
        .hover_group()
        .child(line)
        .child(hit)
}

fn drag<S>(ctx: &SepCtx<S>, s: &mut S, d: &Drag) {
    match d.phase {
        Phase::Down => {
            let st = (ctx.lens)(s);
            let width = |id: &str, default: Option<f32>| {
                st.sizes
                    .get(id)
                    .copied()
                    .or(st.widths.get(id).copied())
                    .or(default)
                    .unwrap_or_default()
            };
            let default = |id: &str| {
                ctx.order
                    .iter()
                    .find(|(k, _)| k == id)
                    .and_then(|(_, s)| *s)
            };
            let (a0, b0) = (
                st.widths
                    .get(&ctx.a)
                    .copied()
                    .unwrap_or_else(|| width(&ctx.a, default(&ctx.a))),
                st.widths
                    .get(&ctx.b)
                    .copied()
                    .unwrap_or_else(|| width(&ctx.b, default(&ctx.b))),
            );
            st.drag = Some(PanelDrag {
                a: ctx.a.clone(),
                b: ctx.b.clone(),
                a0,
                b0,
                before: (st.sizes.get(&ctx.a).copied(), st.sizes.get(&ctx.b).copied()),
                sized: ctx.sized,
                min: (ctx.limits.0 .0, ctx.limits.1 .0),
                max: (ctx.limits.0 .1, ctx.limits.1 .1),
                moved: false,
            });
        }
        Phase::Move => {
            let st = (ctx.lens)(s);
            let Some(g) = st.drag.as_mut() else { return };
            let total = g.a0 + g.b0;
            let lo = g.min.0.max(g.max.1.map_or(f32::MIN, |m| total - m));
            let hi = g.max.0.unwrap_or(f32::MAX).min(total - g.min.1);
            let a = (g.a0 + d.dx).min(hi).max(lo);
            g.moved = true;
            let (ka, kb, sized) = (g.a.clone(), g.b.clone(), g.sized);
            // A flexible panel stays flexible: it takes whatever its sized neighbour leaves.
            let both_flexible = !sized.0 && !sized.1;
            if sized.0 || both_flexible {
                st.sizes.insert(ka, a);
            }
            if sized.1 || both_flexible {
                st.sizes.insert(kb, total - a);
            }
        }
        Phase::Up => {
            let st = (ctx.lens)(s);
            let Some(g) = st.drag.take() else { return };
            if d.cancelled() {
                for (id, was) in [(&g.a, g.before.0), (&g.b, g.before.1)] {
                    match was {
                        Some(w) => st.sizes.insert(id.clone(), w),
                        None => st.sizes.remove(id),
                    };
                }
                return;
            }
            if !g.moved {
                return;
            }
            let widths: Vec<f32> = ctx
                .order
                .iter()
                .map(|(id, default)| {
                    st.sizes
                        .get(id)
                        .copied()
                        .or(*default)
                        .or(st.widths.get(id).copied())
                        .unwrap_or_default()
                })
                .collect();
            // A flexible panel's width is what its sized neighbour left it.
            let widths = settle_flexible(&widths, ctx, st, &g);
            if let Some(f) = &ctx.on_resize {
                f(s, &widths);
            }
        }
    }
}

/// The reported width of a flexible panel beside the drag: its start plus what its neighbour gave.
fn settle_flexible<S>(
    widths: &[f32],
    ctx: &SepCtx<S>,
    st: &PanelGroupState,
    g: &PanelDrag,
) -> Vec<f32> {
    let total = g.a0 + g.b0;
    ctx.order
        .iter()
        .zip(widths)
        .map(|((id, _), w)| {
            if st.sizes.contains_key(id) {
                *w
            } else if *id == g.a {
                st.sizes.get(&g.b).map_or(*w, |b| total - b)
            } else if *id == g.b {
                st.sizes.get(&g.a).map_or(*w, |a| total - a)
            } else {
                *w
            }
        })
        .collect()
}
