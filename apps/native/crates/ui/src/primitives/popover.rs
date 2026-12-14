//! The popover (`popover.tsx`): a floating surface opened by a trigger, placed on a side and an
//! alignment, moved to the other side when it would leave the window, closed by Esc or a press
//! outside. Opening moves focus into it; Esc gives focus back to what had it. Nested popovers close
//! innermost first. This is the one floating layer: menus, selects and pickers build on it.

use std::rc::Rc;

use gpui_kit::TestSupportExt as _;
use gpui_kit::{
    anchored, canvas, deferred, div, point, prelude::*, AnyElement, App, Bounds, ElementId, Entity,
    FocusHandle, Global, KeyDownEvent, MouseButton, MouseDownEvent, Pixels, SharedString, Window,
};
use moduo_tokens::Token;

use crate::space::sp;
use crate::style;
use crate::theme;

/// Which side of the trigger the surface opens on.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Side {
    Top,
    #[default]
    Bottom,
}

/// How the surface lines up with the trigger along that side.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Align {
    #[default]
    Start,
    Center,
    End,
}

type Content = Rc<dyn Fn(&mut Window, &mut App) -> AnyElement>;

/// What one popover keeps between renders.
pub struct PopoverState {
    open: bool,
    trigger: Bounds<Pixels>,
    surface: Bounds<Pixels>,
    focus: Option<FocusHandle>,
    restore: Option<FocusHandle>,
}

/// The open popovers, innermost last: only the innermost closes on Esc, and a press outside
/// closes each one it lands outside of.
#[derive(Default)]
struct OpenStack(Vec<Entity<PopoverState>>);

impl Global for OpenStack {}

/// What runs each time a popover opens.
type OnOpen = Rc<dyn Fn(&mut Window, &mut App)>;
type Nudge = Rc<dyn Fn(&mut Window, &mut App) -> Pixels>;

#[derive(IntoElement)]
pub struct Popover {
    id: ElementId,
    trigger: AnyElement,
    content: Option<Content>,
    side: Side,
    align: Align,
    padding: Option<Pixels>,
    request: Option<Rc<std::cell::Cell<bool>>>,
    /// The trigger sits on the active fill while open (`data-[state=open]:bg-state-active`).
    fill_open: bool,
    /// How far the trigger's exact (unsnapped) edge sits right of its laid-out one.
    nudge: Option<Nudge>,
    on_open: Option<OnOpen>,
    width: Option<Pixels>,
    surface_id: Option<SharedString>,
}

impl Popover {
    pub fn new(id: impl Into<ElementId>, trigger: impl IntoElement) -> Self {
        Self {
            id: id.into(),
            trigger: trigger.into_any_element(),
            content: None,
            side: Side::Bottom,
            align: Align::Start,
            padding: None,
            request: None,
            fill_open: false,
            nudge: None,
            on_open: None,
            width: None,
            surface_id: None,
        }
    }

    pub fn content(
        mut self,
        content: impl Fn(&mut Window, &mut App) -> AnyElement + 'static,
    ) -> Self {
        self.content = Some(Rc::new(content));
        self
    }

    pub fn side(mut self, side: Side) -> Self {
        self.side = side;
        self
    }

    pub fn align(mut self, align: Align) -> Self {
        self.align = align;
        self
    }

    /// The surface's inner padding (`p-0`, `p-1.5`); 4 px unless set.
    pub fn padding(mut self, padding: Pixels) -> Self {
        self.padding = Some(padding);
        self
    }

    /// The surface's width, its border and padding inside it (`w-64`, `w-80`).
    pub fn width(mut self, width: Pixels) -> Self {
        self.width = Some(width);
        self
    }

    /// The surface's own element id (what tests and the parity player find).
    pub fn surface_id(mut self, id: impl Into<SharedString>) -> Self {
        self.surface_id = Some(id.into());
        self
    }

    /// Runs each time it opens (a panel that starts over, focuses its field).
    pub fn on_open(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_open = Some(Rc::new(f));
        self
    }

    /// Opened from outside (a key, a press elsewhere): set the flag and redraw; the next render
    /// opens the popover as a press on the trigger would, then clears it.
    /// While open, the trigger sits on `state-active` (`data-[state=open]:bg-state-active` on a
    /// header's Filter and Display).
    pub fn fill_when_open(mut self) -> Self {
        self.fill_open = true;
        self
    }

    /// The trigger's exact edge, `nudge` right of where it is laid out. The web places the surface
    /// from the unsnapped layout (a header word's 69.53 px, which GPUI lays out at 70) and rounds
    /// it to a device pixel (floating-ui's `roundByDPR`); GPUI's `anchored` rounds to a whole
    /// logical pixel. With a nudge the surface takes the web's half pixel.
    pub fn anchor_nudge(
        mut self,
        nudge: impl Fn(&mut Window, &mut App) -> Pixels + 'static,
    ) -> Self {
        self.nudge = Some(Rc::new(nudge));
        self
    }

    pub fn open_on(mut self, request: Rc<std::cell::Cell<bool>>) -> Self {
        self.request = Some(request);
        self
    }

    /// The surface corner that sits on the trigger corner.
    fn corners(&self) -> (gpui_kit::Anchor, gpui_kit::Anchor) {
        use gpui_kit::Anchor::*;
        match (self.side, self.align) {
            (Side::Bottom, Align::Start) => (TopLeft, BottomLeft),
            (Side::Bottom, Align::Center) => (TopCenter, BottomCenter),
            (Side::Bottom, Align::End) => (TopRight, BottomRight),
            (Side::Top, Align::Start) => (BottomLeft, TopLeft),
            (Side::Top, Align::Center) => (BottomCenter, TopCenter),
            (Side::Top, Align::End) => (BottomRight, TopRight),
        }
    }
}

fn close(state: &Entity<PopoverState>, window: &mut Window, cx: &mut App) {
    let restore = state.update(cx, |s, cx| {
        s.open = false;
        cx.notify();
        s.restore.take()
    });
    cx.default_global::<OpenStack>().0.retain(|e| e != state);
    if let Some(restore) = restore {
        restore.focus(window, cx);
    }
    window.refresh();
}

/// Closes the innermost open popover (a panel's pick is done, as Radix's `onOpenChange(false)`).
pub fn dismiss_popover(window: &mut Window, cx: &mut App) {
    let top = cx.default_global::<OpenStack>().0.last().cloned();
    if let Some(state) = top {
        close(&state, window, cx);
    }
}

impl RenderOnce for Popover {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let state = window.use_keyed_state(self.id.clone(), cx, |_, _| PopoverState {
            open: false,
            trigger: Bounds::default(),
            surface: Bounds::default(),
            focus: None,
            restore: None,
        });
        let focus = state.update(cx, |s, cx| {
            s.focus.get_or_insert_with(|| cx.focus_handle()).clone()
        });
        let (open, trigger) = {
            let s = state.read(cx);
            (s.open, s.trigger)
        };
        let (surface_corner, trigger_corner) = self.corners();
        let offset = match self.side {
            Side::Bottom => sp(1.),
            Side::Top => -sp(1.),
        };

        if self.request.as_ref().is_some_and(|r| r.take()) && !open {
            let previous = window.focused(cx);
            state.update(cx, |s, cx| {
                s.open = true;
                s.restore = previous;
                cx.notify();
            });
            cx.default_global::<OpenStack>().0.push(state.clone());
            focus.focus(window, cx);
            if let Some(f) = self.on_open.clone() {
                f(window, cx);
            }
            window.refresh();
        }
        let open = state.read(cx).open;
        let toggle = state.clone();
        let opener = focus.clone();
        let on_open = self.on_open.clone();
        let measure = state.clone();
        let wrapper = div()
            .id(self.id.clone())
            .relative()
            .flex_none()
            .when(open && self.fill_open, |el| {
                el.rounded(theme::px(cx, Token::RadiusMd))
                    .bg(theme::color(cx, Token::StateActive))
            })
            .child(self.trigger)
            // Records where the trigger is, for the surface to attach to.
            .child(
                canvas(
                    move |bounds, _, cx| measure.update(cx, |s, _| s.trigger = bounds),
                    |_, _, _, _| {},
                )
                .absolute()
                .inset_0()
                .size_full(),
            )
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .on_click(move |_, window, cx| {
                if toggle.read(cx).open {
                    close(&toggle, window, cx);
                    return;
                }
                let previous = window.focused(cx);
                toggle.update(cx, |s, cx| {
                    s.open = true;
                    s.restore = previous;
                    cx.notify();
                });
                cx.default_global::<OpenStack>().0.push(toggle.clone());
                opener.focus(window, cx);
                if let Some(f) = &on_open {
                    f(window, cx);
                }
                window.refresh();
            });

        let Some(content) = self.content.filter(|_| open) else {
            return wrapper;
        };
        let escape = state.clone();
        let outside = state.clone();
        let measure_surface = state.clone();
        let surface = style::floating_surface(
            div()
                .id(ElementId::Name(
                    self.surface_id
                        .clone()
                        .unwrap_or_else(|| format!("{}-surface", self.id).into()),
                ))
                .test_support()
                .when_some(self.width, |el, w| el.w(w))
                .track_focus(&focus)
                .p(self.padding.unwrap_or(sp(1.)))
                .occlude()
                .child(content(window, cx))
                .child(
                    canvas(
                        move |bounds, _, cx| measure_surface.update(cx, |s, _| s.surface = bounds),
                        |_, _, _, _| {},
                    )
                    .absolute()
                    .inset_0()
                    .size_full(),
                )
                .on_key_down(move |e: &KeyDownEvent, window, cx| {
                    if e.keystroke.key == "escape" && !e.keystroke.modifiers.modified() {
                        cx.stop_propagation();
                        close(&escape, window, cx);
                    }
                })
                .on_mouse_down_out(move |e: &MouseDownEvent, window, cx| {
                    // Not when the press lands in a popover opened from this one.
                    let stack = cx.default_global::<OpenStack>().0.clone();
                    let mine = stack.iter().position(|s| *s == outside);
                    let inside_inner = mine.is_some_and(|at| {
                        stack[at + 1..]
                            .iter()
                            .any(|inner| inner.read(cx).surface.contains(&e.position))
                    });
                    if !inside_inner {
                        close(&outside, window, cx);
                    }
                }),
            cx,
        )
        .shadow(style::shadow(cx, Token::ShadowMd));
        let surface = match self.nudge {
            Some(nudge) => {
                let nudge = nudge(window, cx);
                let w = self
                    .width
                    .unwrap_or_else(|| state.read(cx).surface.size.width);
                let x = f32::from(match self.align {
                    Align::Start => trigger.left(),
                    Align::Center => trigger.center().x - w / 2.,
                    Align::End => trigger.right() - w,
                });
                let scale = window.scale_factor().max(1.);
                let web = ((x + f32::from(nudge)) * scale).round() / scale;
                div()
                    .relative()
                    .left(Pixels::from(web - x.round()))
                    .child(surface)
                    .into_any_element()
            }
            None => surface.into_any_element(),
        };
        // The surface takes no room where the trigger is: it floats over everything.
        wrapper.child(
            div().absolute().top_0().left_0().size_0().child(
                deferred(
                    anchored()
                        .attach(trigger, trigger_corner)
                        .anchor(surface_corner)
                        .offset(point(sp(0.), offset))
                        .child(surface),
                )
                .with_priority(super::menu::floating_priority(cx)),
            ),
        )
    }
}
