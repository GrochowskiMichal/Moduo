//! The popover (`popover.tsx`) and the overlay layer every floating thing in a window lives in.
//!
//! # How overlays work in Moduo
//!
//! A floating surface (a popover, a menu, a select's list, a dialog, a sheet) is not drawn where
//! its trigger is: it goes into the window's [`Overlays`], which the window mounts above its
//! body with [`root`]. A window view does this once:
//!
//! ```ignore
//! fn view(s: &Window, cx: &mut Cx<Window>) -> El {
//!     let mut overlays = Overlays::new(cx);          // also installs the tooltip look
//!     let body = shell(s, &mut overlays);             // primitives push into it as they build
//!     overlays.toasts(&s.toasts, |s| &mut s.toasts);  // the toast host, bottom right
//!     root(body, overlays)
//! }
//! ```
//!
//! A surface whose content opens surfaces of its own (a popover in a popover, a menu in a
//! dialog) builds that content into a nested `Overlays::default()` and hands it over with
//! `.nested(..)`: the nested surfaces then mount after their parent and stack above it.
//!
//! Every overlay primitive takes `&mut Overlays` in its `.build(..)` and returns the element that
//! stays in place (the trigger), or nothing for a surface without one (a dialog). Primitives are
//! controlled: the caller keeps whether a surface is open in its own state and builds it only
//! then; the surface reports closing through its callback.
//!
//! What the layer guarantees, for every surface built on it:
//! - **Placement.** A surface anchored to a trigger (`El::anchored_fit`) opens on its side, moves
//!   to the other side when it would leave the window, and is clamped inside the window, also
//!   when the window is narrower or shorter than the surface.
//! - **Dismissal.** Each open surface is a Rune modal scoped to the overlay host
//!   ([`MODAL_HOST`]): it traps focus, a press outside closes it, Escape closes the topmost one
//!   only, and focus goes back to what had it when the surface opened. A surface opened from
//!   inside another (a popover in a dialog, a submenu) stays live above it.
//! - **Toasts stay live.** The toast host is mounted outside the modal host, so a press on a
//!   toast while a dialog is open reaches the toast and does not close the dialog.
//! - **A menu item that opens a dialog** closes the menu and opens the dialog in the same
//!   change; the modal stack hands focus straight to the dialog, never back to the menu's
//!   trigger.
//! - **Look.** Everything floating draws with `style::floating_surface` and arrives with the
//!   `.motion-pop` pattern ([`pop_in`]).
//!
//! The popover itself: a floating surface opened by a trigger, placed on a side and an
//! alignment, closed by Esc or a press outside. Opening moves focus into it; closing gives focus
//! back. Nested popovers close innermost first. Menus, selects and pickers build on the same
//! layer.

use std::rc::Rc;

use moduo_tokens::Token;
use rune::{Curve, Cx, Easing, El, Transition, Tx, Vec2};

use crate::space::sp;
use crate::{motion, style, theme};

/// The key of the element every modal surface is scoped to: the window body and its overlays.
/// The toast host sits outside it.
pub const MODAL_HOST: &str = "overlay-host";

/// The key of the outermost element [`root`] mounts.
pub const ROOT_KEY: &str = "overlay-root";

/// A window's overlay layer: the floating surfaces its view built this pass, in paint order, and
/// its toast host. Create one per view pass, hand `&mut` to every primitive that floats, and
/// mount it with [`root`].
#[derive(Clone, Default)]
pub struct Overlays {
    layer: Vec<El>,
    toasts: Option<El>,
    /// The toasts step under the floating surfaces (a bottom-bar card is open into their spot).
    toasts_under: bool,
}

impl Overlays {
    /// A new layer for this view pass; it also installs Moduo's tooltip look
    /// ([`super::tooltip::install`]).
    pub fn new<S: 'static>(cx: &mut Cx<S>) -> Self {
        super::tooltip::install(cx);
        Self::default()
    }

    /// Adds a surface (or a scrim) above everything pushed before it.
    pub fn push(&mut self, el: El) {
        self.layer.push(el);
    }

    /// Appends a nested layer (the overlays a surface's own content built) after everything in
    /// this one, so a surface opened from inside another stacks above it.
    pub fn append(&mut self, nested: Overlays) {
        self.layer.extend(nested.layer);
        if nested.toasts.is_some() {
            self.toasts = nested.toasts;
            self.toasts_under = nested.toasts_under;
        }
    }

    /// Whether nothing floats.
    pub fn is_empty(&self) -> bool {
        self.layer.is_empty() && self.toasts.is_none()
    }

    /// Sets the toast host (`super::toast` does, through `Overlays::toasts`).
    pub(crate) fn set_toasts(&mut self, region: Option<El>, under: bool) {
        self.toasts = region;
        self.toasts_under = under;
    }

    /// One surface of a window (a rail, a centre, a pane) as a Rune `region`: `build` runs again
    /// only when a `Tracked` value it read was written (or the appearance or the time region
    /// changed); otherwise its last subtree is reused whole, and so are the floating surfaces it
    /// pushed, replayed into this layer in their order.
    ///
    /// `build` must read the state it shows through `Tracked` values. Debug builds build every
    /// reused region again to check (Rune's own check), and this panics on the first difference,
    /// so a stale region fails the test that showed it.
    ///
    /// The floating surfaces are kept per `id` on the UI thread: `id` is unique within a window,
    /// and one thread draws one window's Tasks at a time.
    #[cfg_attr(debug_assertions, track_caller)]
    pub fn region(&mut self, id: &str, build: impl FnOnce(&mut Overlays) -> El) -> El {
        #[cfg(debug_assertions)]
        let warned = rune::memo::region_warnings().len();
        let mut fresh = None;
        let inputs = (crate::theme::epoch(), crate::region::time_region());
        let el = rune::region_with(id, inputs, || {
            let mut nested = Overlays::default();
            let el = build(&mut nested);
            fresh = Some(nested);
            el
        });
        // Built (or, in a debug build, built again to check the reuse): these are the floats.
        // Reused in a release build: the floats the last build pushed.
        let floats = match fresh {
            Some(nested) => {
                FLOATS.with_borrow_mut(|f| f.insert(id.to_string(), nested.clone()));
                Some(nested)
            }
            None => FLOATS.with_borrow(|f| f.get(id).cloned()),
        };
        if let Some(nested) = floats {
            self.append(nested);
        }
        #[cfg(debug_assertions)]
        if let Some(stale) = rune::memo::region_warnings().get(warned) {
            panic!("{stale}");
        }
        el
    }
}

thread_local! {
    /// The floating surfaces each `Overlays::region` pushed when it last built.
    static FLOATS: std::cell::RefCell<std::collections::HashMap<String, Overlays>> =
        std::cell::RefCell::new(std::collections::HashMap::new());
}

/// Mounts `overlays` above `body`, which fills the window: the body and its floating surfaces in
/// the modal host ([`MODAL_HOST`]), the toast host above and outside it; or, while a surface has
/// opened into the toasts' spot, under the floating surfaces (`ToastPlace::AboveBar`).
pub fn root(body: El, overlays: Overlays) -> El {
    let Overlays {
        layer,
        toasts,
        toasts_under,
    } = overlays;
    let (under, over) = if toasts_under {
        (toasts, None)
    } else {
        (None, toasts)
    };
    let host = rune::el()
        .key(MODAL_HOST)
        .w_full()
        .h_full()
        .child(body.w_full().h_full())
        .children(under)
        .children(layer);
    rune::el()
        .key(ROOT_KEY)
        .w_full()
        .h_full()
        .child(host)
        .children(over)
}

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

impl Side {
    pub(crate) fn rune(self) -> rune::Side {
        match self {
            Side::Top => rune::Side::Top,
            Side::Bottom => rune::Side::Bottom,
        }
    }
}

impl Align {
    pub(crate) fn rune(self) -> rune::Align {
        match self {
            Align::Start => rune::Align::Start,
            Align::Center => rune::Align::Center,
            Align::End => rune::Align::End,
        }
    }
}

fn tween(d: std::time::Duration, easing: [f32; 4]) -> Curve {
    Curve::tween(
        d.as_secs_f32(),
        Easing::cubic(easing[0], easing[1], easing[2], easing[3]),
    )
}

/// The `.motion-pop` entrance: fades in and grows from the side it opened on (only fades under
/// reduced motion); leaves with a fade.
pub(crate) fn pop_in(el: El, side: rune::Side, align: rune::Align) -> El {
    let spec = motion::spec(motion::Pattern::Pop, &theme::tokens());
    let along = match align {
        rune::Align::Start => 0.0,
        rune::Align::Center => 0.5,
        rune::Align::End => 1.0,
    };
    let origin = match side {
        rune::Side::Top => Vec2::new(along, 1.0),
        rune::Side::Bottom => Vec2::new(along, 0.0),
        rune::Side::Left => Vec2::new(1.0, along),
        rune::Side::Right => Vec2::new(0.0, along),
    };
    let t = if spec.scale_from < 1.0 {
        Transition::scale_anchor(spec.scale_from, origin).combined(Transition::opacity())
    } else {
        Transition::opacity()
    };
    let enter = spec.movement.max(spec.fade);
    el.transition(t).transition_motion(
        tween(enter, spec.easing),
        Curve::tween(spec.fade.as_secs_f32(), Easing::EASE_IN),
    )
}

/// A slide-and-fade entrance from `(dx, dy)` over `movement` (a sheet, a toast); a fade alone
/// when it does not move.
pub(crate) fn slide_in(el: El, dx: f32, dy: f32, movement: std::time::Duration) -> El {
    let spec = motion::spec(motion::Pattern::Panel, &theme::tokens());
    let t = if movement.is_zero() || (dx == 0.0 && dy == 0.0) {
        Transition::opacity()
    } else {
        Transition::offset(dx, dy).combined(Transition::opacity())
    };
    el.transition(t).transition_motion(
        tween(movement.max(spec.fade), spec.easing),
        Curve::tween(spec.fade.as_secs_f32(), Easing::EASE_IN),
    )
}

type OpenChange<S> = Rc<dyn Fn(&mut S, bool, &mut Tx)>;

/// A floating surface from a trigger. Controlled: the caller keeps `open` and flips it in
/// [`Popover::on_open_change`]; pressing the trigger asks to open (or close), a press outside or
/// Esc asks to close.
pub struct Popover<S> {
    key: String,
    trigger: El,
    content: Option<El>,
    open: bool,
    side: Side,
    align: Align,
    padding: Option<f32>,
    width: Option<f32>,
    fill_open: bool,
    surface_key: Option<String>,
    role: &'static str,
    on_open_change: Option<OpenChange<S>>,
    nested: Option<Overlays>,
}

impl<S: 'static> Popover<S> {
    /// `key` names the trigger's anchor (`{key}`) and the surface (`{key}-surface`).
    pub fn new(key: impl Into<String>, trigger: El) -> Self {
        Self {
            key: key.into(),
            trigger,
            content: None,
            open: false,
            side: Side::Bottom,
            align: Align::Start,
            padding: None,
            width: None,
            fill_open: false,
            surface_key: None,
            role: "dialog",
            on_open_change: None,
            nested: None,
        }
    }

    /// What the surface shows (built only while open is cheapest: `if open { .content(..) }`).
    pub fn content(mut self, content: El) -> Self {
        self.content = Some(content);
        self
    }

    /// The overlays the content built (a popover inside this one): they mount above it.
    pub fn nested(mut self, nested: Overlays) -> Self {
        self.nested = Some(nested);
        self
    }

    pub fn open(mut self, open: bool) -> Self {
        self.open = open;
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
    pub fn padding(mut self, padding: f32) -> Self {
        self.padding = Some(padding);
        self
    }

    /// The surface's width, its border and padding inside it (`w-64`, `w-80`).
    pub fn width(mut self, width: f32) -> Self {
        self.width = Some(width);
        self
    }

    /// The surface's own key (what tests and the parity player find).
    pub fn surface_key(mut self, key: impl Into<String>) -> Self {
        self.surface_key = Some(key.into());
        self
    }

    /// The surface's role (`dialog` unless set; a listbox picker says `listbox`).
    pub fn role(mut self, role: &'static str) -> Self {
        self.role = role;
        self
    }

    /// While open, the trigger sits on `state-active` (`data-[state=open]:bg-state-active` on a
    /// header's Filter and Display).
    pub fn fill_when_open(mut self) -> Self {
        self.fill_open = true;
        self
    }

    /// Runs when the popover asks to open (`true`, a press on the trigger) or to close (`false`:
    /// the trigger again, a press outside, Esc). A panel that starts over on open does it here.
    pub fn on_open_change(mut self, f: impl Fn(&mut S, bool) + 'static) -> Self {
        self.on_open_change = Some(Rc::new(move |s, open, _| f(s, open)));
        self
    }

    /// [`Popover::on_open_change`] with the change's transaction (to move focus, say).
    pub fn on_open_change_tx(mut self, f: impl Fn(&mut S, bool, &mut Tx) + 'static) -> Self {
        self.on_open_change = Some(Rc::new(f));
        self
    }

    /// Pushes the open surface into `overlays` and returns the trigger.
    pub fn build(self, overlays: &mut Overlays) -> El {
        let open = self.open;
        let change = self.on_open_change.clone();
        let toggle = change.clone();
        let mut trigger = self.trigger.expanded(open);
        if let Some(f) = toggle {
            trigger = trigger.on_press_tx(move |s: &mut S, tx: &mut Tx| f(s, !open, tx));
        }
        let mut anchor = rune::row().key(self.key.clone()).child(trigger);
        if open && self.fill_open {
            anchor = anchor
                .radius(theme::px(Token::RadiusMd))
                .fill(theme::c(Token::StateActive));
        }
        if !open {
            return anchor;
        }
        let surface_key = self
            .surface_key
            .unwrap_or_else(|| format!("{}-surface", self.key));
        let mut surface = rune::col()
            .key(surface_key)
            .role(self.role)
            // The padding sits inside the 1 px border, as the web's border-box does.
            .padding(self.padding.unwrap_or(sp(1.)) + 1.0) // design-literal: the border's width
            .children(self.content);
        if let Some(w) = self.width {
            surface = surface.w(w);
        }
        overlays.push(float(
            surface,
            &self.key,
            self.side.rune(),
            self.align.rune(),
            change.map(|f| Rc::new(move |s: &mut S, tx: &mut Tx| f(s, false, tx)) as CloseFn<S>),
        ));
        if let Some(nested) = self.nested {
            overlays.append(nested);
        }
        anchor
    }
}

/// A close request.
pub(crate) type CloseFn<S> = Rc<dyn Fn(&mut S, &mut Tx)>;

/// Makes `surface` a floating surface anchored to `anchor` on `side`/`align`, 4 px off it: the
/// look, the placement (flip and clamp inside the window), the modal (focus in and back, a
/// press outside or Esc runs `close`) and the entrance.
pub(crate) fn float<S: 'static>(
    surface: El,
    anchor: &str,
    side: rune::Side,
    align: rune::Align,
    close: Option<CloseFn<S>>,
) -> El {
    let surface = style::floating_surface(surface)
        .anchored_fit(anchor, side, align, sp(1.))
        .focus_return(anchor);
    let surface = match close {
        Some(f) => surface.modal_tx(true, move |s: &mut S, tx: &mut Tx| f(s, tx)),
        None => surface.modal_trap(),
    }
    .modal_scope(MODAL_HOST);
    pop_in(surface, side, align)
}
