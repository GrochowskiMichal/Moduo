//! A virtual list for mixed-height items (`virtual-stack.tsx`). Short stacks (under
//! `VIRTUALIZE_FROM` items) render every item in flow. Long ones build only the items near the
//! viewport (plus `overscan`), placed from estimates that are replaced by measured heights as items
//! are drawn, keeping the item at the top of the view still while they change. The active group's
//! header sticks at the top and is pushed up by the next one; pinned items stay built anywhere;
//! `scroll_to(key, seq)` brings an item into view once per request. Items are keyed by a stable id.

use std::collections::HashMap;
use std::rc::Rc;

use gpui_kit::TestSupportExt as _;
use gpui_kit::{
    canvas, div, point, prelude::*, AnyElement, App, ElementId, Pixels, ScrollHandle, SharedString,
    Window,
};

/// Below this many items a stack renders them all in flow.
pub const VIRTUALIZE_FROM: usize = 120;

/// Where an item is drawn: in the list, or as the stuck header.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Place {
    pub sticky: bool,
}

type Render = Rc<dyn Fn(usize, Place, &mut Window, &mut App) -> AnyElement>;
type KeyFn = Rc<dyn Fn(usize) -> SharedString>;
type Estimate = Rc<dyn Fn(usize) -> Pixels>;

/// What a stack keeps between frames.
pub struct VirtualStackState {
    scroll: ScrollHandle,
    heights: HashMap<SharedString, Pixels>,
    viewport: Pixels,
    /// The item at the top of the view and its layout offset, to hold it still.
    anchor: Option<(SharedString, Pixels)>,
    seq: Option<u64>,
    /// The last `scroll_by` request applied.
    by_seq: Option<u64>,
}

#[derive(IntoElement)]
pub struct VirtualStack {
    id: SharedString,
    count: usize,
    render: Render,
    key: KeyFn,
    estimate: Estimate,
    sticky: Vec<usize>,
    pinned: Vec<usize>,
    scroll_to: Option<(SharedString, u64)>,
    scroll_by: Option<(Pixels, u64)>,
    virtualize_from: usize,
    overscan: usize,
}

impl VirtualStack {
    pub fn new(
        id: impl Into<SharedString>,
        count: usize,
        render: impl Fn(usize, Place, &mut Window, &mut App) -> AnyElement + 'static,
    ) -> Self {
        Self {
            id: id.into(),
            count,
            render: Rc::new(render),
            key: Rc::new(|i| SharedString::from(i.to_string())),
            estimate: Rc::new(|_| crate::space::sp(8.)),
            sticky: Vec::new(),
            pinned: Vec::new(),
            scroll_to: None,
            scroll_by: None,
            virtualize_from: VIRTUALIZE_FROM,
            overscan: 8,
        }
    }

    /// A stable key per item (a task id, a group key).
    pub fn key(mut self, f: impl Fn(usize) -> SharedString + 'static) -> Self {
        self.key = Rc::new(f);
        self
    }

    /// A first guess at an item's height, corrected once it is drawn.
    pub fn estimate(mut self, f: impl Fn(usize) -> Pixels + 'static) -> Self {
        self.estimate = Rc::new(f);
        self
    }

    /// Group headers, in order: the active one sticks at the top.
    pub fn sticky(mut self, indexes: Vec<usize>) -> Self {
        self.sticky = indexes;
        self
    }

    /// Items that stay built wherever they are (the row being dragged).
    pub fn pinned(mut self, indexes: Vec<usize>) -> Self {
        self.pinned = indexes;
        self
    }

    /// Bring the item with this key into view; a new `seq` asks again.
    pub fn scroll_to(mut self, request: Option<(SharedString, u64)>) -> Self {
        self.scroll_to = request;
        self
    }

    /// Scroll by this much (down when positive), once per new `seq` (a drag's auto-scroll).
    pub fn scroll_by(mut self, request: Option<(Pixels, u64)>) -> Self {
        self.scroll_by = request;
        self
    }

    pub fn virtualize_from(mut self, n: usize) -> Self {
        self.virtualize_from = n;
        self
    }

    pub fn overscan(mut self, n: usize) -> Self {
        self.overscan = n;
        self
    }
}

impl RenderOnce for VirtualStack {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let state = window.use_keyed_state(
            ElementId::Name(format!("{}-virtual", self.id).into()),
            cx,
            |_, _| VirtualStackState {
                scroll: ScrollHandle::new(),
                heights: HashMap::new(),
                viewport: Pixels::ZERO,
                anchor: None,
                seq: None,
                by_seq: None,
            },
        );
        let scroll = state.read(cx).scroll.clone();
        let viewport_id = ElementId::Name(self.id.clone());
        // A new scroll-by request moves the view once.
        let mut by = Pixels::ZERO;
        if let Some((delta, seq)) = self.scroll_by {
            if state.read(cx).by_seq != Some(seq) {
                by = delta;
                state.update(cx, |s, _| s.by_seq = Some(seq));
            }
        }
        if self.count < self.virtualize_from {
            if by != Pixels::ZERO {
                let max = scroll.max_offset().y;
                let y = (-scroll.offset().y + by).max(Pixels::ZERO).min(max);
                scroll.set_offset(point(scroll.offset().x, -y));
            }
            // A new scroll request brings its item into view (the items are the scroll's children).
            if let Some((key, seq)) = self.scroll_to.clone() {
                if state.read(cx).seq != Some(seq) {
                    if let Some(ix) = (0..self.count).position(|i| (self.key)(i) == key) {
                        scroll.scroll_to_item(ix);
                    }
                    state.update(cx, |s, _| s.seq = Some(seq));
                }
            }
            let items: Vec<AnyElement> = (0..self.count)
                .map(|i| (self.render)(i, Place { sticky: false }, window, cx))
                .collect();
            return div()
                .id(viewport_id)
                .test_support()
                .size_full()
                .overflow_y_scroll()
                .track_scroll(&scroll)
                .children(items)
                .into_any_element();
        }

        // Layout from measured heights, else estimates.
        let keys: Vec<SharedString> = (0..self.count).map(|i| (self.key)(i)).collect();
        let (heights, viewport) = {
            let s = state.read(cx);
            let hs: Vec<Pixels> = keys
                .iter()
                .enumerate()
                .map(|(i, k)| {
                    s.heights
                        .get(k)
                        .copied()
                        .unwrap_or_else(|| (self.estimate)(i))
                })
                .collect();
            (
                hs,
                if s.viewport > Pixels::ZERO {
                    s.viewport
                } else {
                    window.viewport_size().height
                },
            )
        };
        let mut offsets = Vec::with_capacity(self.count + 1);
        let mut y = Pixels::ZERO;
        for h in &heights {
            offsets.push(y);
            y += *h;
        }
        let total = y;
        let max_top = (total - viewport).max(Pixels::ZERO);
        let mut top = (-scroll.offset().y).max(Pixels::ZERO);

        // Hold the item at the top still when heights above it changed.
        let anchor = state.read(cx).anchor.clone();
        if let Some((key, was)) = anchor {
            if let Some(ix) = keys.iter().position(|k| *k == key) {
                let delta = offsets[ix] - was;
                if delta != Pixels::ZERO {
                    top = (top + delta).max(Pixels::ZERO).min(max_top);
                }
            }
        }
        // A new scroll request brings its item into view.
        if let Some((key, seq)) = self.scroll_to.clone() {
            if state.read(cx).seq != Some(seq) {
                if let Some(ix) = keys.iter().position(|k| *k == key) {
                    let (start, end) = (offsets[ix], offsets[ix] + heights[ix]);
                    if start < top {
                        top = start;
                    } else if end > top + viewport {
                        top = end - viewport;
                    }
                }
                state.update(cx, |s, _| s.seq = Some(seq));
            }
        }
        top = (top + by).max(Pixels::ZERO).min(max_top);
        scroll.set_offset(point(scroll.offset().x, -top));

        let first = offsets
            .partition_point(|o| *o + Pixels::ZERO <= top)
            .saturating_sub(1);
        let last = offsets.partition_point(|o| *o < top + viewport);
        let from = first.saturating_sub(self.overscan);
        let to = (last + self.overscan).min(self.count);
        state.update(cx, |s, _| {
            s.anchor = keys.get(first).map(|k| (k.clone(), offsets[first]))
        });
        let mut shown: Vec<usize> = (from..to).collect();
        for &p in &self.pinned {
            if p < self.count && !(from..to).contains(&p) {
                shown.push(p);
            }
        }
        let mut content = div().relative().w_full().h(total);
        for i in shown {
            let item = (self.render)(i, Place { sticky: false }, window, cx);
            let (measure, key) = (state.clone(), keys[i].clone());
            content = content.child(
                div()
                    .absolute()
                    .left_0()
                    .right_0()
                    .top(offsets[i])
                    .child(item)
                    .child(
                        canvas(
                            move |b, window, cx| {
                                let h = b.size.height;
                                let changed = measure.read(cx).heights.get(&key) != Some(&h);
                                if changed && h > Pixels::ZERO {
                                    measure.update(cx, |s, _| {
                                        s.heights.insert(key.clone(), h);
                                    });
                                    window.refresh();
                                }
                            },
                            |_, _, _, _| {},
                        )
                        .absolute()
                        .inset_0()
                        .size_full(),
                    ),
            );
        }

        // The active header sticks, pushed up as the next one arrives.
        let active = self
            .sticky
            .iter()
            .rev()
            .find(|&&s| s < self.count && offsets[s] < top)
            .copied();
        let overlay = active.map(|a| {
            let next = self
                .sticky
                .iter()
                .find(|&&s| s > a && s < self.count)
                .map(|&s| offsets[s]);
            let y = next.map_or(Pixels::ZERO, |n| (n - top - heights[a]).min(Pixels::ZERO));
            let el = (self.render)(a, Place { sticky: true }, window, cx);
            div().absolute().left_0().right_0().top(y).child(el)
        });

        let measure = state.clone();
        div()
            .id(ElementId::Name(format!("{}-frame", self.id).into()))
            .relative()
            .size_full()
            .overflow_hidden()
            .child(
                div()
                    .id(viewport_id)
                    .test_support()
                    .size_full()
                    .overflow_y_scroll()
                    .track_scroll(&scroll)
                    .on_scroll(|_, window, _| window.refresh())
                    .child(content)
                    .child(
                        canvas(
                            move |b, window, cx| {
                                let h = b.size.height;
                                if measure.read(cx).viewport != h {
                                    measure.update(cx, |s, _| s.viewport = h);
                                    window.refresh();
                                }
                            },
                            |_, _, _, _| {},
                        )
                        .absolute()
                        .inset_0()
                        .size_full(),
                    ),
            )
            .children(overlay)
            .into_any_element()
    }
}
