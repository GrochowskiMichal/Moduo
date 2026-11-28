//! Resizable panels (`resizable.tsx`, react-resizable-panels): a horizontal group whose panels sit
//! `--panel-gap` apart, with a separator in each gap that grabs over 16 px (half over each edge).
//! A drag moves the two panels beside it and stops at their minimums; a hidden panel gives its space
//! and its gap back; the sizes are reported once, when a drag ends (never per pointer move).

use std::collections::HashMap;
use std::rc::Rc;

use gpui_kit::TestSupportExt as _;
use gpui_kit::{
    canvas, div, prelude::*, px, AnyElement, App, CursorStyle, ElementId, MouseButton,
    MouseDownEvent, MouseMoveEvent, MouseUpEvent, Pixels, SharedString, Window,
};
use moduo_tokens::Token;

use crate::theme;

type OnResize = Rc<dyn Fn(&[Pixels], &mut Window, &mut App)>;

/// The grab area of a separator, whatever the gap (`resizeTargetMinimumSize`, fine pointer).
const GRAB: f32 = 16.0; // design-literal: the library's 16 px target, not a design value

/// One panel of a group.
pub struct Panel {
    id: SharedString,
    size: Option<Pixels>,
    min: Pixels,
    visible: bool,
    children: Vec<AnyElement>,
}

impl Panel {
    pub fn new(id: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            size: None,
            min: Pixels::ZERO,
            visible: true,
            children: Vec::new(),
        }
    }

    /// Its starting width; a panel without one takes the space left.
    pub fn size(mut self, size: Pixels) -> Self {
        self.size = Some(size);
        self
    }

    pub fn min(mut self, min: Pixels) -> Self {
        self.min = min;
        self
    }

    pub fn visible(mut self, visible: bool) -> Self {
        self.visible = visible;
        self
    }
}

impl ParentElement for Panel {
    fn extend(&mut self, elements: impl IntoIterator<Item = AnyElement>) {
        self.children.extend(elements);
    }
}

struct Drag {
    a: SharedString,
    b: SharedString,
    start_x: Pixels,
    a0: Pixels,
    b0: Pixels,
    min_a: Pixels,
    min_b: Pixels,
    moved: bool,
}

/// What a group keeps between frames: the widths a drag set, the measured ones, the drag.
#[derive(Default)]
pub struct PanelGroupState {
    sizes: HashMap<SharedString, Pixels>,
    widths: HashMap<SharedString, Pixels>,
    drag: Option<Drag>,
}

#[derive(IntoElement)]
pub struct PanelGroup {
    id: SharedString,
    panels: Vec<Panel>,
    on_resize: Option<OnResize>,
}

impl PanelGroup {
    pub fn new(id: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            panels: Vec::new(),
            on_resize: None,
        }
    }

    pub fn panel(mut self, panel: Panel) -> Self {
        self.panels.push(panel);
        self
    }

    /// The visible panels' widths, once per drag end.
    pub fn on_resize(mut self, f: impl Fn(&[Pixels], &mut Window, &mut App) + 'static) -> Self {
        self.on_resize = Some(Rc::new(f));
        self
    }
}

impl RenderOnce for PanelGroup {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let state = window.use_keyed_state(
            ElementId::Name(format!("{}-panels", self.id).into()),
            cx,
            |_, _| PanelGroupState::default(),
        );
        let gap = theme::px(cx, Token::PanelGap);
        let visible: Vec<Panel> = self.panels.into_iter().filter(|p| p.visible).collect();
        let order: Vec<(SharedString, Option<Pixels>)> =
            visible.iter().map(|p| (p.id.clone(), p.size)).collect();
        let mins: Vec<Pixels> = visible.iter().map(|p| p.min).collect();
        let sizes = state.read(cx).sizes.clone();
        let line = theme::color(cx, Token::Border);
        let active = theme::color(cx, Token::Primary);
        let dragging = state.read(cx).drag.as_ref().map(|d| d.a.clone());
        let count = visible.len();
        let mut row = div()
            .id(ElementId::Name(self.id.clone()))
            .size_full()
            .flex()
            .overflow_hidden();
        for (i, panel) in visible.into_iter().enumerate() {
            let size = sizes.get(&panel.id).copied().or(panel.size);
            let measure = state.clone();
            let pid = panel.id.clone();
            row = row.child(
                div()
                    .id(ElementId::Name(panel.id.clone()))
                    .test_support()
                    .relative()
                    .h_full()
                    .min_w(panel.min)
                    .map(|el| match size {
                        Some(s) => el.w(s).flex_none(),
                        None => el.flex_1().min_w(panel.min),
                    })
                    .overflow_hidden()
                    .children(panel.children)
                    .child(
                        canvas(
                            move |b, _, cx| {
                                measure.update(cx, |s, _| {
                                    s.widths.insert(pid.clone(), b.size.width);
                                })
                            },
                            |_, _, _, _| {},
                        )
                        .absolute()
                        .inset_0()
                        .size_full(),
                    ),
            );
            if i + 1 < count {
                let (a, b) = (order[i].0.clone(), order[i + 1].0.clone());
                let (min_a, min_b) = (mins[i], mins[i + 1]);
                let start = state.clone();
                let is_active = dragging.as_ref() == Some(&a);
                let sep_id = format!("{}-sep-{i}", self.id);
                row = row.child(
                    div()
                        .id(ElementId::Name(sep_id.clone().into()))
                        .test_support()
                        .group(SharedString::from(sep_id.clone()))
                        .relative()
                        .flex_none()
                        .w(gap)
                        .h_full()
                        .child(
                            div()
                                .absolute()
                                .top(crate::space::sp(2.))
                                .bottom(crate::space::sp(2.))
                                .left(gap / 2.)
                                .w(px(1.)) // design-literal: a hairline
                                .when(is_active, |el| el.bg(active))
                                .when(!is_active, |el| {
                                    el.group_hover(SharedString::from(sep_id.clone()), move |s| {
                                        s.bg(line)
                                    })
                                }),
                        )
                        .child(
                            div()
                                .id(ElementId::Name(format!("{sep_id}-hit").into()))
                                .test_support()
                                .absolute()
                                .top_0()
                                .bottom_0()
                                .left((gap - px(GRAB)) / 2.)
                                .w(px(GRAB))
                                .cursor(CursorStyle::ResizeLeftRight)
                                .on_mouse_down(
                                    MouseButton::Left,
                                    move |e: &MouseDownEvent, _, cx| {
                                        cx.stop_propagation();
                                        start.update(cx, |s, _| {
                                            let a0 = s.widths.get(&a).copied().unwrap_or_default();
                                            let b0 = s.widths.get(&b).copied().unwrap_or_default();
                                            s.drag = Some(Drag {
                                                a: a.clone(),
                                                b: b.clone(),
                                                start_x: e.position.x,
                                                a0,
                                                b0,
                                                min_a,
                                                min_b,
                                                moved: false,
                                            });
                                        });
                                    },
                                ),
                        ),
                );
            }
        }
        // While a drag runs, the whole window follows the pointer and ends it.
        let moving = state.clone();
        let ending = state.clone();
        let report = self.on_resize.clone();
        let ids: Vec<SharedString> = order.iter().map(|(id, _)| id.clone()).collect();
        let defaults: Vec<Option<Pixels>> = order.iter().map(|(_, s)| *s).collect();
        row.child(
            canvas(
                |_, _, _| {},
                move |_, _, window, _| {
                    let moving = moving.clone();
                    window.on_mouse_event(move |e: &MouseMoveEvent, _, window, cx| {
                        let changed = moving.update(cx, |s, _| {
                            let Some(d) = s.drag.as_mut() else {
                                return false;
                            };
                            let dx = e.position.x - d.start_x;
                            let total = d.a0 + d.b0;
                            let a = (d.a0 + dx).max(d.min_a).min(total - d.min_b);
                            d.moved = true;
                            let (ka, kb) = (d.a.clone(), d.b.clone());
                            s.sizes.insert(ka, a);
                            s.sizes.insert(kb, total - a);
                            true
                        });
                        if changed {
                            window.refresh();
                        }
                    });
                    let ending = ending.clone();
                    let report = report.clone();
                    let ids = ids.clone();
                    let defaults = defaults.clone();
                    window.on_mouse_event(move |_: &MouseUpEvent, _, window, cx| {
                        let done = ending.update(cx, |s, _| s.drag.take());
                        let Some(drag) = done else { return };
                        if !drag.moved {
                            return;
                        }
                        let widths: Vec<Pixels> = {
                            let s = ending.read(cx);
                            ids.iter()
                                .zip(&defaults)
                                .map(|(id, d)| {
                                    s.sizes
                                        .get(id)
                                        .copied()
                                        .or(*d)
                                        .or(s.widths.get(id).copied())
                                        .unwrap_or_default()
                                })
                                .collect()
                        };
                        if let Some(f) = &report {
                            f(&widths, window, cx);
                        }
                        window.refresh();
                    });
                },
            )
            .absolute()
            .size_0(),
        )
    }
}
