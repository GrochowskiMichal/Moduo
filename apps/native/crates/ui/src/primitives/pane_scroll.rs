//! A pane that scrolls (`.pane-scroll` in global.css): the scrollbar is thin and token-coloured,
//! hidden at rest like macOS overlay bars, and its gutter is always reserved, so content never jumps sideways when it starts to overflow.
//! It goes on the element that scrolls, never on a wrapper.
//!
//! Drawn with rune-kit's scroll bar (dragging the thumb scrolls, the track pages, the wheel over
//! the bar scrolls the pane), in Moduo's look: a `--scroll-thumb` pill in a `scroll_gutter()`
//! strip that turns `--scroll-thumb-hover` under the pointer or while dragged.
//!
//! Layout (rune's rule): the pane fills its parent's height, so the parent needs a bounded height
//! and every column between it and the bounded ancestor needs `.min_h(0.0)`.

use moduo_tokens::Token;
use rune::{col, El, ScrollSpec};
use rune_kit::{ScrollBar, ScrollBarStyle};

use crate::space::sp;
use crate::theme;

/// The reserved gutter, as wide as a classic scrollbar (10–11 px).
pub fn scroll_gutter() -> f32 {
    sp(2.5)
}

/// Moduo's scroll bar on a vertical scroll viewport: a 6 px thumb in the reserved gutter, drawn
/// over the viewport's own end edge (the content leaves the gutter free), never shorter than
/// 24 px. Like macOS overlay scroll bars (and the web app on them) it follows the system "Show
/// scroll bars" setting: hidden at rest, shown while scrolling or with the pointer over the bar.
pub fn pane_scroll_bar(viewport: El) -> El {
    let gutter = scroll_gutter();
    let thumb = sp(1.5);
    let style = ScrollBarStyle::native(
        theme::c(Token::ScrollThumb),
        theme::c(Token::ScrollThumbHover),
    )
    .webkit_parts(gutter, (gutter - thumb) / 2.0, 0.0)
    .min_thumb(sp(6.0))
    .inside();
    viewport.scroll_bar_styled(style)
}

/// A scrolling pane. Its parts are keyed `<id>` (the pane), `<id>-viewport` (what scrolls; hand
/// this key to `Tx::scroll_into_view_in`) and `<id>-content`.
pub struct PaneScroll {
    id: String,
    children: Vec<El>,
}

impl PaneScroll {
    pub fn new(id: impl Into<String>) -> Self {
        Self {
            id: id.into(),
            children: Vec::new(),
        }
    }

    pub fn child(mut self, child: El) -> Self {
        self.children.push(child);
        self
    }

    pub fn children(mut self, children: impl IntoIterator<Item = El>) -> Self {
        self.children.extend(children);
        self
    }

    pub fn build(self) -> El {
        let content = col()
            .key(format!("{}-content", self.id))
            .w_full()
            .pr(scroll_gutter())
            .children(self.children);
        let viewport = col()
            .key(format!("{}-viewport", self.id))
            .w_full()
            .grow(1.0)
            .min_h(0.0)
            .scroll(ScrollSpec {
                stick_bottom: false,
            })
            .child(content);
        col()
            .key(self.id)
            .w_full()
            .h_full()
            .min_h(0.0)
            .child(pane_scroll_bar(viewport))
    }
}
