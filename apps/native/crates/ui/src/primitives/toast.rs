//! Toasts (`sonner.tsx`, `undo-toast.tsx`; LC-4): a host at the bottom centre of every window,
//! just above the bottom bar's centre where there is one, else 16 px in from the window's edge.
//! Two show at once, 6 px apart, the newest nearest the bar; they leave after their time (held
//! while the pointer is over them) and carry an optional action. They draw above the modal layer
//! and a press on one never counts as outside a dialog; while a bar surface (a Live card) is open
//! into their spot they step under the floating surfaces.
//!
//! The toasts live in the window's state as a [`Toasts`]; a handler shows one with
//! [`Toasts::show`] or [`Toasts::undo`]. The view mounts the host with [`Overlays::toasts`], and
//! the window's `poll` hook runs [`Toasts::poll`] so the clock runs:
//!
//! ```ignore
//! fn poll(s: &mut Window, clock: f64, tx: &mut Tx) -> bool {
//!     s.toasts.poll(clock, tx)
//! }
//! ```

use std::rc::Rc;
use std::time::Duration;

use moduo_tokens::Token;
use rune::{El, Tx};

use super::popover::{slide_in, Overlays};
use super::{Button, ButtonSize, ButtonVariant};
use crate::icon::{icon, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::{motion, style, theme};

/// How long a toast stays (sonner's default).
pub const TOAST_DURATION: Duration = Duration::from_millis(4000);
/// The one undo window (`UNDO_TOAST_MS`).
pub const UNDO_TOAST_DURATION: Duration = Duration::from_millis(8000);
/// How many toasts show at once (`TOASTS_VISIBLE`): a third pushes the oldest out of sight.
const VISIBLE: usize = 2;
/// The key of the toast host.
pub const TOAST_HOST: &str = "toast-host";

type Action<S> = Rc<dyn Fn(&mut S)>;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ToastKind {
    /// The neutral voice: success feedback and undo use it too.
    #[default]
    Default,
    Success,
    Error,
}

impl ToastKind {
    pub const ALL: [ToastKind; 3] = [Self::Default, Self::Success, Self::Error];
}

/// One toast. Text is sentence case and names the thing ("Task deleted").
pub struct Toast<S> {
    id: Option<String>,
    title: String,
    description: Option<String>,
    kind: ToastKind,
    action: Option<(String, Action<S>)>,
    duration: Duration,
}

impl<S> Toast<S> {
    pub fn new(title: impl Into<String>) -> Self {
        Self {
            id: None,
            title: title.into(),
            description: None,
            kind: ToastKind::Default,
            action: None,
            duration: TOAST_DURATION,
        }
    }

    /// A stable id: a later toast with it replaces this one instead of stacking.
    pub fn id(mut self, id: impl Into<String>) -> Self {
        self.id = Some(id.into());
        self
    }

    pub fn description(mut self, text: impl Into<String>) -> Self {
        self.description = Some(text.into());
        self
    }

    pub fn kind(mut self, kind: ToastKind) -> Self {
        self.kind = kind;
        self
    }

    /// A button in the toast; pressing it runs `f` once and dismisses the toast.
    pub fn action(mut self, label: impl Into<String>, f: impl Fn(&mut S) + 'static) -> Self {
        self.action = Some((label.into(), Rc::new(f)));
        self
    }

    pub fn duration(mut self, duration: Duration) -> Self {
        self.duration = duration;
        self
    }
}

/// A shown toast, to dismiss it or find its elements (`{id}`, `{id}-action`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ToastId(String);

impl ToastId {
    pub fn element_id(&self) -> String {
        self.0.clone()
    }
}

struct Item<S> {
    toast: Toast<S>,
    id: String,
    remaining: Duration,
    /// The clock when the time left was last counted; None until the first poll.
    last: Option<f64>,
}

/// The window's toasts: keep one in the window's state.
pub struct Toasts<S> {
    items: Vec<Item<S>>,
    next: usize,
    hovered: bool,
}

impl<S> Default for Toasts<S> {
    fn default() -> Self {
        Self {
            items: Vec::new(),
            next: 0,
            hovered: false,
        }
    }
}

impl<S: 'static> Toasts<S> {
    /// Shows a toast; one with the id of a shown one replaces it.
    pub fn show(&mut self, toast: Toast<S>) -> ToastId {
        let id = toast.id.clone().unwrap_or_else(|| {
            self.next += 1;
            format!("toast-{}", self.next)
        });
        self.items.retain(|i| i.id != id);
        self.items.push(Item {
            remaining: toast.duration,
            toast,
            id: id.clone(),
            last: None,
        });
        ToastId(id)
    }

    /// The neutral toast with Undo for the undo window: the app's one soft-destructive grammar.
    pub fn undo(
        &mut self,
        title: impl Into<String>,
        on_undo: impl Fn(&mut S) + 'static,
    ) -> ToastId {
        self.show(
            Toast::new(title)
                .action("Undo", on_undo)
                .duration(UNDO_TOAST_DURATION),
        )
    }

    /// Takes a toast away; false when it had already gone.
    pub fn dismiss(&mut self, id: &ToastId) -> bool {
        self.remove(&id.0)
    }

    fn remove(&mut self, id: &str) -> bool {
        let before = self.items.len();
        self.items.retain(|i| i.id != id);
        if self.items.is_empty() {
            self.hovered = false;
        }
        self.items.len() != before
    }

    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }

    /// Whether the toast is shown.
    pub fn is_shown(&self, id: &ToastId) -> bool {
        self.items.iter().any(|i| i.id == id.0)
    }

    /// Runs the clock (call it from the window's `poll`): counts down the time left while the
    /// pointer is off the toasts, takes away the ones whose time ran out and asks to wake when
    /// the next one is due. True when a toast left.
    pub fn poll(&mut self, clock: f64, tx: &mut Tx) -> bool {
        let hovered = self.hovered;
        for i in &mut self.items {
            if let Some(last) = i.last.filter(|_| !hovered) {
                let spent = Duration::from_secs_f64((clock - last).max(0.0));
                i.remaining = i.remaining.saturating_sub(spent);
            }
            i.last = Some(clock);
        }
        let before = self.items.len();
        self.items.retain(|i| !i.remaining.is_zero());
        let changed = self.items.len() != before;
        if self.items.is_empty() {
            self.hovered = false;
        } else if !hovered {
            if let Some(next) = self.items.iter().map(|i| i.remaining).min() {
                tx.wake_after(next);
            }
        }
        changed
    }
}

fn card<S: 'static>(item: &Item<S>, lens: fn(&mut S) -> &mut Toasts<S>) -> El {
    let t = &item.toast;
    let fg = match t.kind {
        ToastKind::Default => Token::PopoverForeground,
        ToastKind::Success => Token::Success,
        ToastKind::Error => Token::Destructive,
    };
    let glyph = match t.kind {
        ToastKind::Default => None,
        ToastKind::Success => Some(IconName::CircleCheck),
        ToastKind::Error => Some(IconName::OctagonX),
    };
    let words = rune::col()
        .grow(1.)
        .gap(sp(0.5))
        .child(text::styled(
            t.title.clone(),
            text::font(Family::Sans, Token::TextSm, Token::FontWeightMedium),
            fg,
        ))
        .children(t.description.clone().map(|d| {
            text::styled(
                d,
                text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
                Token::MutedForeground,
            )
        }));
    let mut el = rune::row()
        .key(item.id.clone())
        .role("status")
        .w(sp(89.))
        .items_start()
        .gap(sp(1.5))
        .padding(sp(4.))
        .radius(theme::px(Token::RadiusMd))
        .border(1.0, theme::c(Token::Border))
        .fill(theme::c(Token::Popover))
        .on_hover_change(move |s: &mut S, inside: bool, _tx: &mut Tx| {
            let toasts = lens(s);
            toasts.hovered = inside && !toasts.items.is_empty();
        })
        .children(glyph.map(|g| icon(g, IconSize::Sm, theme::c(fg))))
        .child(words);
    if let Some((label, f)) = t.action.clone() {
        let id = item.id.clone();
        el = el.child(
            Button::new(label)
                .key(format!("{}-action", item.id))
                .size(ButtonSize::Sm)
                .variant(ButtonVariant::Secondary)
                .on_press(move |s: &mut S| {
                    if lens(s).remove(&id) {
                        f(s);
                    }
                })
                .build(),
        );
    }
    style::with_shadow(el, Token::ShadowLg)
}

/// Where the toasts sit (`sonner.tsx` offset).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ToastPlace {
    /// No bottom bar (sign-in, the workspace step): the window's 16 px edge inset.
    #[default]
    Edge,
    /// Just above the bottom bar's centre. `under_surface`: a bar surface is open into this spot,
    /// so the toasts step under the floating surfaces.
    AboveBar { under_surface: bool },
}

impl Overlays {
    /// Mounts the toast host at the window's bottom centre ([`ToastPlace::Edge`]). `lens` finds
    /// the toasts in the window's state.
    pub fn toasts<S: 'static>(&mut self, toasts: &Toasts<S>, lens: fn(&mut S) -> &mut Toasts<S>) {
        self.toasts_at(toasts, lens, ToastPlace::Edge);
    }

    /// Mounts the toast host at the bottom centre, `place` saying how far up. Outside the modal
    /// host, so a press on a toast never counts as outside a dialog, unless it steps under.
    pub fn toasts_at<S: 'static>(
        &mut self,
        toasts: &Toasts<S>,
        lens: fn(&mut S) -> &mut Toasts<S>,
        place: ToastPlace,
    ) {
        let (bottom, under) = match place {
            ToastPlace::Edge => (theme::px(Token::PanelGap) * 2.0, false),
            ToastPlace::AboveBar { under_surface } => (
                theme::px(Token::BarH) + theme::px(Token::PanelGap),
                under_surface,
            ),
        };
        if toasts.items.is_empty() {
            self.set_toasts(None, false);
            return;
        }
        let spec = motion::spec(motion::Pattern::Panel, &theme::tokens());
        let start = toasts.items.len().saturating_sub(VISIBLE);
        let cards = toasts.items[start..]
            .iter()
            .map(|item| slide_in(card(item, lens), 0., spec.shift_from, spec.movement));
        let host = rune::col()
            .key(TOAST_HOST)
            .pin(Some(0.), None, Some(0.), Some(bottom))
            .gap(sp(1.5))
            .items_center()
            .children(cards);
        self.set_toasts(Some(host), under);
    }
}
