//! A virtual list for mixed-height items (`virtual-stack.tsx`), as a thin layer over Rune's
//! [`El::virtual_rows`]: what it adds is Moduo's pane (the reserved gutter and the token scroll
//! bar of [`pane_scroll_bar`]) and the old builder's names. Everything else is Rune's:
//!
//! - **Only the visible rows are built.** Layout calls the row builder for the rows in the mounted
//!   window (the viewport plus [`VirtualStack::overscan`] viewports either side; Rune's default is
//!   2, the Tasks lists ask for [`OVERSCAN`]), so a 10,000-row Tasks list costs a key per row plus
//!   the rows it mounts. With
//!   [`VirtualStack::version`] even the key scan is skipped while the rows are unchanged.
//! - **Heights.** Unvisited rows use the estimate; a built row's measured height replaces it,
//!   keyed by the row's key, and the row at the top of the view holds still while heights above it
//!   change. Rows whose heights are known up front (a fixed-height list, a density's `--row-h`)
//!   say so with [`VirtualStack::heights`]: the scroll extent and every jump are exact from the
//!   first frame.
//! - **Sticky group headers.** [`VirtualStack::sticky`] names the header rows: the active one stays
//!   built and pinned at the top, pushed up by the next.
//! - **Scroll to reveal.** [`VirtualStack::reveal`] names the cursor's row: when the key changes
//!   the list scrolls it into view, built or not (the Tasks list's cursor). To reveal the same row
//!   again, or from a handler, call `tx.scroll_into_view(key)` (or `tx.scroll_into_view_in(id,
//!   key)`): every row's key is the one `key` gives it.
//! - **Drag auto-scroll.** [`VirtualStack::drag_auto_scroll`] scrolls while a held `on_drag`
//!   press nears an edge (a row reorder); payload drags auto-scroll by default.
//!
//! Handlers in a row find their item by its key or id, never by the index (Rune's rule).
//! Layout (rune's rule): the stack fills its parent's height, so the parent needs a bounded
//! height and every column above it `.min_h(0.0)`.

use std::borrow::Cow;

use rune::{col, DragAutoScroll, El, GrowthSpec, ScrollSpec};

use super::pane_scroll::{pane_scroll_bar, scroll_gutter};

/// The old in-flow threshold. Rune mounts every row of a list this short anyway (it fits in the
/// overscan window), so the stack no longer switches modes; kept for callers that size by it.
pub const VIRTUALIZE_FROM: usize = 120;

type KeyFn<S> = Box<dyn for<'a> Fn(&'a S, usize) -> Cow<'a, str>>;
type BuildFn<S> = Box<dyn Fn(&S, usize) -> El>;
type HeightFn<S> = Box<dyn Fn(&S, usize) -> Option<f32>>;

/// Rows kept built either side of the viewport, in viewports, and how near its ends the viewport
/// comes before the window moves, for a long list (`overscan(OVERSCAN.0, OVERSCAN.1)`): half a
/// screen. Rune's default of two mounts five screens of rows, every one laid out and drawn on
/// each scroll frame; it also mounts a short list whole, which this doesn't.
pub const OVERSCAN: (f32, f32) = (0.5, 0.25);

/// A virtual list keyed `<id>` (the scroll viewport), its rows in `<id>-rows`.
pub struct VirtualStack<S> {
    id: String,
    count: usize,
    estimate: f32,
    key: KeyFn<S>,
    render: BuildFn<S>,
    heights: Option<(HeightFn<S>, Option<u64>)>,
    version: Option<u64>,
    sticky: Vec<usize>,
    reveal: Option<String>,
    overscan: Option<(f32, f32)>,
    auto_scroll: bool,
    gutter: bool,
}

impl<S: 'static> VirtualStack<S> {
    /// `count` rows, row `i` keyed `key(s, i)` (a task id, a group key: stable, unique) and built
    /// by `render(s, i)`; `estimate` is the height of a row not yet built.
    pub fn new(
        id: impl Into<String>,
        count: usize,
        estimate: f32,
        key: impl for<'a> Fn(&'a S, usize) -> Cow<'a, str> + 'static,
        render: impl Fn(&S, usize) -> El + 'static,
    ) -> Self {
        Self {
            id: id.into(),
            count,
            estimate,
            key: Box::new(key),
            render: Box::new(render),
            heights: None,
            version: None,
            sticky: Vec::new(),
            reveal: None,
            overscan: None,
            auto_scroll: false,
            gutter: true,
        }
    }

    /// Known heights per row (`Some(h)`), or `None` for a row to measure. `version` changes when
    /// any known height does (a density switch); `None` re-reads them every commit.
    pub fn heights(
        mut self,
        f: impl Fn(&S, usize) -> Option<f32> + 'static,
        version: Option<u64>,
    ) -> Self {
        self.heights = Some((Box::new(f), version));
        self
    }

    /// The rows' keys are those of the last commit with the same `version`: bump it whenever rows
    /// are reordered, filtered or replaced.
    pub fn version(mut self, version: u64) -> Self {
        self.version = Some(version);
        self
    }

    /// Group header rows, by index: the active one sticks at the top and hands over to the next.
    pub fn sticky(mut self, indexes: Vec<usize>) -> Self {
        self.sticky = indexes;
        self
    }

    /// The cursor's row: when this key changes, the list brings that row into view.
    pub fn reveal(mut self, key: Option<impl Into<String>>) -> Self {
        self.reveal = key.map(Into::into);
        self
    }

    /// Viewports of rows kept built either side of the viewport, and how close the viewport comes
    /// to the window's ends before it moves (Rune's `virtual_overscan`).
    pub fn overscan(mut self, overscan: f32, edge: f32) -> Self {
        self.overscan = Some((overscan, edge));
        self
    }

    /// Scroll while a held drag nears the top or bottom edge (a row being reordered).
    pub fn drag_auto_scroll(mut self, on: bool) -> Self {
        self.auto_scroll = on;
        self
    }

    /// Rows run to the pane's end and the bar floats over them (macOS's overlay scroll bars,
    /// where the web's `scrollbar-gutter: stable` reserves nothing).
    pub fn overlay_bar(mut self) -> Self {
        self.gutter = false;
        self
    }

    pub fn build(self) -> El {
        let key = self.key;
        let render = self.render;
        // CSS skips a sticky element when it picks a scroll anchor: a stuck header never moves
        // with the content, so anchoring to it drifts the list (it opened rows under the header).
        let stuck: std::rc::Rc<[usize]> = self.sticky.clone().into();
        let mut rows = col()
            .key(format!("{}-rows", self.id))
            .w_full()
            .pr(if self.gutter { scroll_gutter() } else { 0.0 })
            .growth(GrowthSpec::default())
            .virtual_rows(
                self.count,
                self.estimate,
                move |s: &S, i| key(s, i),
                move |s: &S, i| {
                    let row = render(s, i);
                    if stuck.contains(&i) {
                        row.no_scroll_anchor()
                    } else {
                        row
                    }
                },
            );
        if let Some(v) = self.version {
            rows = rows.virtual_rows_version(v);
        }
        if let Some((f, version)) = self.heights {
            rows = rows.virtual_row_heights(move |s: &S, i| f(s, i));
            if let Some(v) = version {
                rows = rows.virtual_row_heights_version(v);
            }
        }
        if !self.sticky.is_empty() {
            rows = rows.virtual_sticky_headers(self.sticky);
        }
        if let Some((overscan, edge)) = self.overscan {
            rows = rows.virtual_overscan(overscan, edge);
        }
        rows = rows
            .reveal_selected(true)
            .virtual_selected_row(self.reveal.as_deref());
        let mut viewport = col()
            .key(self.id)
            .w_full()
            .h_full()
            .min_h(0.0)
            .scroll(ScrollSpec {
                stick_bottom: false,
            })
            .child(rows);
        if self.auto_scroll {
            viewport =
                viewport.scroll_drag_auto_scroll(DragAutoScroll::default().on_pointer_drag(true));
        }
        pane_scroll_bar(viewport)
    }
}
