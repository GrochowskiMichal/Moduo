//! A pane that scrolls (`.pane-scroll` in global.css): the scrollbar is thin and token-coloured,
//! and its gutter is always reserved, so content never jumps sideways when it starts to overflow.
//! It goes on the element that scrolls, never on a wrapper.

use gpui_kit::TestSupportExt as _;
use gpui_kit::{
    canvas, div, fill, point, prelude::*, size, AnyElement, App, Bounds, ElementId, Pixels,
    ScrollHandle, SharedString, Window,
};
use moduo_tokens::Token;

use crate::space::sp;
use crate::theme;

/// The reserved gutter, as wide as a classic scrollbar (10–11 px).
pub fn scroll_gutter() -> Pixels {
    sp(2.5)
}

#[derive(IntoElement)]
pub struct PaneScroll {
    id: SharedString,
    children: Vec<AnyElement>,
}

impl PaneScroll {
    pub fn new(id: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            children: Vec::new(),
        }
    }
}

impl ParentElement for PaneScroll {
    fn extend(&mut self, elements: impl IntoIterator<Item = AnyElement>) {
        self.children.extend(elements);
    }
}

impl RenderOnce for PaneScroll {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let handle = window
            .use_keyed_state(
                ElementId::Name(format!("{}-scroll", self.id).into()),
                cx,
                |_, _| ScrollHandle::new(),
            )
            .read(cx)
            .clone();
        let gutter = scroll_gutter();
        let thumb_color = theme::color(cx, Token::ScrollThumb);
        let radius = gutter;
        let watch = handle.clone();
        div()
            .id(ElementId::Name(self.id.clone()))
            .test_support()
            .relative()
            .size_full()
            .child(
                div()
                    .id(ElementId::Name(format!("{}-viewport", self.id).into()))
                    .size_full()
                    .overflow_y_scroll()
                    .track_scroll(&handle)
                    .on_scroll(|_, window, _| window.refresh())
                    .child(
                        div()
                            .id(ElementId::Name(format!("{}-content", self.id).into()))
                            .test_support()
                            .mr(gutter)
                            .children(self.children),
                    ),
            )
            .child(
                canvas(
                    |_, _, _| {},
                    move |bounds: Bounds<Pixels>, _, window, _| {
                        let max = watch.max_offset().y;
                        if max <= Pixels::ZERO {
                            return;
                        }
                        let view = bounds.size.height;
                        let content = view + max;
                        let thumb_h = (view * (view / content)).max(sp(6.));
                        let scrolled = (-watch.offset().y).max(Pixels::ZERO).min(max);
                        let y = (view - thumb_h) * (scrolled / max);
                        let w = sp(1.5);
                        let x = bounds.origin.x + (bounds.size.width - w) / 2.;
                        window.paint_quad(
                            fill(
                                Bounds::new(point(x, bounds.origin.y + y), size(w, thumb_h)),
                                thumb_color,
                            )
                            .corner_radii(radius),
                        );
                    },
                )
                .absolute()
                .top_0()
                .right_0()
                .bottom_0()
                .w(gutter),
            )
    }
}
