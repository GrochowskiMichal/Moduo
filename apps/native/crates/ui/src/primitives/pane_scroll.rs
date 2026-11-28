//! A pane that scrolls (`.pane-scroll` in global.css): the scrollbar is thin and token-coloured,
//! and its gutter is always reserved, so content never jumps sideways when it starts to overflow.
//! It goes on the element that scrolls, never on a wrapper.

use gpui_kit::TestSupportExt as _;
use gpui_kit::{
    canvas, div, fill, point, prelude::*, size, AnyElement, App, Bounds, ElementId, MouseButton,
    MouseDownEvent, MouseMoveEvent, MouseUpEvent, Pixels, ScrollHandle, SharedString, Window,
};
use moduo_tokens::Token;

use crate::space::sp;
use crate::theme;

/// The reserved gutter, as wide as a classic scrollbar (10–11 px).
pub fn scroll_gutter() -> Pixels {
    sp(2.5)
}

/// The bar's state between frames: the handle, a thumb drag, and hover.
pub struct PaneScrollState {
    handle: ScrollHandle,
    /// Pointer y and scroll offset when a thumb drag began.
    drag: Option<(Pixels, Pixels)>,
    hovered: bool,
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
        let state = window.use_keyed_state(
            ElementId::Name(format!("{}-scroll", self.id).into()),
            cx,
            |_, _| PaneScrollState {
                handle: ScrollHandle::new(),
                drag: None,
                hovered: false,
            },
        );
        let handle = state.read(cx).handle.clone();
        let lit = state.read(cx).hovered || state.read(cx).drag.is_some();
        let gutter = scroll_gutter();
        let thumb_color = theme::color(
            cx,
            if lit {
                Token::ScrollThumbHover
            } else {
                Token::ScrollThumb
            },
        );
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
            .child({
                let (down, hover, mv, up) =
                    (state.clone(), state.clone(), state.clone(), state.clone());
                let grab = handle.clone();
                div()
                    .id(ElementId::Name(format!("{}-bar", self.id).into()))
                    .test_support()
                    .absolute()
                    .top_0()
                    .right_0()
                    .bottom_0()
                    .w(gutter)
                    .on_hover(move |on, window, cx| {
                        hover.update(cx, |s, _| s.hovered = *on);
                        window.refresh();
                    })
                    .on_mouse_down(MouseButton::Left, move |e: &MouseDownEvent, _, cx| {
                        cx.stop_propagation();
                        let offset = grab.offset().y;
                        down.update(cx, |s, _| s.drag = Some((e.position.y, offset)));
                    })
                    .child(
                        canvas(
                            |_, _, _| {},
                            move |bounds: Bounds<Pixels>, _, window, _| {
                                let max = watch.max_offset().y;
                                // A thumb drag moves the content by the track's ratio, from anywhere in the window.
                                let (mv, up, track) = (mv.clone(), up.clone(), watch.clone());
                                let view = bounds.size.height;
                                window.on_mouse_event(move |e: &MouseMoveEvent, _, window, cx| {
                                    let Some((y0, off0)) = mv.read(cx).drag else {
                                        return;
                                    };
                                    let max = track.max_offset().y;
                                    if max <= Pixels::ZERO || view <= Pixels::ZERO {
                                        return;
                                    }
                                    let ratio = (view + max) / view;
                                    let next = (off0 - (e.position.y - y0) * ratio)
                                        .min(Pixels::ZERO)
                                        .max(-max);
                                    track.set_offset(point(track.offset().x, next));
                                    window.refresh();
                                });
                                window.on_mouse_event(move |_: &MouseUpEvent, _, window, cx| {
                                    if up.read(cx).drag.is_some() {
                                        up.update(cx, |s, _| s.drag = None);
                                        window.refresh();
                                    }
                                });
                                if max <= Pixels::ZERO {
                                    return;
                                }
                                let content = view + max;
                                let thumb_h = (view * (view / content)).max(sp(6.));
                                let scrolled = (-watch.offset().y).max(Pixels::ZERO).min(max);
                                let y = (view - thumb_h) * (scrolled / max);
                                let w = sp(1.5);
                                let x = bounds.origin.x + (bounds.size.width - w) / 2.;
                                window.paint_quad(
                                    fill(
                                        Bounds::new(
                                            point(x, bounds.origin.y + y),
                                            size(w, thumb_h),
                                        ),
                                        thumb_color,
                                    )
                                    .corner_radii(radius),
                                );
                            },
                        )
                        .size_full(),
                    )
            })
    }
}
