//! The modal layer (`dialog.tsx`, `alert-dialog.tsx`, `sheet.tsx`): Dialog, AlertDialog and Sheet on
//! one stack. Each surface has a scrim, keeps focus inside (the kit's focus trap), and closes on
//! Esc, the topmost only. Focus goes back to what opened it. A press outside closes a Dialog or a
//! Sheet, never an AlertDialog, which needs an answer. Floating surfaces opened inside a modal
//! (menus, popovers) draw above it.
//!
//! Every surface lives in the window's [`Overlays`] (see `popover.rs` for the model): the caller
//! keeps whether it is open in its own state, builds it only then, and closes it in the callback
//! the surface gets (`on_close`). Nothing ever waits on a modal: answers arrive as callbacks.
//! Content that opens surfaces of its own (a menu in a dialog) builds them into a nested
//! `Overlays::default()` handed over with `.nested(..)`, so they stack above the modal.

use std::rc::Rc;
use std::time::Duration;

use moduo_tokens::Token;
use rune::{El, Tx};

use super::popover::{slide_in, Overlays, MODAL_HOST};
use super::{Button, ButtonVariant, IconButton, IconButtonSize};
use crate::icon::IconName;
use crate::space::sp;
use crate::text::{self, Family};
use crate::{style, theme};

type Answer<S> = Rc<dyn Fn(&mut S, &mut Tx)>;

/// The side a sheet comes in from.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum SheetSide {
    Top,
    #[default]
    Right,
    Bottom,
    Left,
}

impl SheetSide {
    pub const ALL: [SheetSide; 4] = [Self::Top, Self::Right, Self::Bottom, Self::Left];
}

/// How a sheet arrives: sliding from its side over `movement`, fading over `fade`. Under reduced
/// motion it does not slide (`from` is None) and only fades.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SheetEntrance {
    pub from: Option<SheetSide>,
    pub movement: Duration,
    pub fade: Duration,
}

pub fn sheet_entrance(side: SheetSide) -> SheetEntrance {
    let movement = theme::duration(Token::MotionSlower);
    let fade = theme::duration(Token::MotionFade);
    SheetEntrance {
        from: (!movement.is_zero()).then_some(side),
        movement,
        fade,
    }
}

/// A dialog's header (`DialogHeader`: `DialogTitle` over `DialogDescription`), for a body that
/// draws its own because its words change with its step.
pub fn dialog_heading(title: Option<&str>, description: Option<&str>) -> Option<El> {
    if title.is_none() && description.is_none() {
        return None;
    }
    let title = title.map(|t| {
        text::styled(
            t,
            text::snug(text::font(
                Family::Display,
                Token::TextLg,
                Token::FontWeightRegular,
            )),
            Token::Foreground,
        )
    });
    let description = description.map(|d| {
        text::styled(
            d,
            text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
            Token::MutedForeground,
        )
        .wrap()
    });
    Some(
        rune::col()
            .gap(sp(2.))
            .children(title)
            .children(description),
    )
}

/// A dialog's or a sheet's ✕ (`absolute top-4 right-4 size-7 [&_svg]:size-4 text-muted-foreground
/// rounded-md hover:bg-state-hover`), placed from the padding box, inside the 1 px edge.
fn close_x<S: 'static>(key: String, close: impl Fn(&mut S, &mut Tx) + 'static) -> El {
    let inset = sp(4.) + 1.0; // design-literal: the surface's 1 px border
    rune::el()
        .pin(None, Some(inset), Some(inset), None)
        .child(style::ring(
            rune::row()
                .key(key)
                .role("button")
                .label("Close")
                .focusable(true)
                .press_on_return()
                .size(sp(7.), sp(7.))
                .items_center()
                .justify_center()
                .radius(theme::px(Token::RadiusMd))
                .hover_fill(theme::c(Token::StateHover))
                .child(crate::icon::icon_px(
                    IconName::X,
                    sp(4.),
                    theme::c(Token::MutedForeground),
                ))
                .on_press_tx(close),
        ))
}

/// The parts every modal surface shares.
struct Frame<S> {
    key: String,
    title: Option<String>,
    description: Option<String>,
    content: Option<El>,
    nested: Option<Overlays>,
    on_close: Option<Answer<S>>,
}

impl<S: 'static> Frame<S> {
    fn new(key: String) -> Self {
        Self {
            key,
            title: None,
            description: None,
            content: None,
            nested: None,
            on_close: None,
        }
    }

    fn close(&self) -> impl Fn(&mut S, &mut Tx) + 'static {
        let f = self.on_close.clone();
        move |s: &mut S, tx: &mut Tx| {
            if let Some(f) = &f {
                f(s, tx);
            }
        }
    }

    /// The surface's body: role, label, card look and the Escape / outside-press dismissal.
    fn body(&self, role: &'static str, outside: bool) -> El {
        let mut body = rune::col()
            .key(self.key.clone())
            .role(role)
            .fill(theme::c(Token::Card));
        if let Some(t) = &self.title {
            body = body.label(t.clone());
        }
        body.modal_tx(outside, self.close()).modal_scope(MODAL_HOST)
    }

    /// The scrim (a press on it is outside the surface).
    fn scrim(&self) -> El {
        rune::el()
            .key(format!("{}-scrim", self.key))
            .pin(Some(0.), Some(0.), Some(0.), Some(0.))
            .fill(theme::c(Token::Scrim))
            .a11y_hidden()
    }

    /// Mounts `frame` (the scrim and the placed body) and the nested layer.
    fn mount(self, frame: El, overlays: &mut Overlays) {
        overlays.push(frame);
        if let Some(n) = self.nested {
            overlays.append(n);
        }
    }
}

macro_rules! frame_setters {
    () => {
        pub fn title(mut self, title: impl Into<String>) -> Self {
            self.f.title = Some(title.into());
            self
        }

        pub fn description(mut self, text: impl Into<String>) -> Self {
            self.f.description = Some(text.into());
            self
        }

        /// The body.
        pub fn content(mut self, content: El) -> Self {
            self.f.content = Some(content);
            self
        }

        /// The overlays the content built (a menu inside the surface): they mount above it.
        pub fn nested(mut self, nested: Overlays) -> Self {
            self.f.nested = Some(nested);
            self
        }

        /// Runs when the surface asks to close (Esc, a press outside, its close control).
        pub fn on_close(mut self, f: impl Fn(&mut S) + 'static) -> Self {
            self.f.on_close = Some(Rc::new(move |s, _| f(s)));
            self
        }

        /// [`Self::on_close`] with the change's transaction.
        pub fn on_close_tx(mut self, f: impl Fn(&mut S, &mut Tx) + 'static) -> Self {
            self.f.on_close = Some(Rc::new(f));
            self
        }
    };
}

/// A full-window, out-of-flow frame for a scrim and a surface.
fn window_frame() -> El {
    rune::col().pin(Some(0.), Some(0.), Some(0.), Some(0.))
}

fn fade_in(el: El) -> El {
    slide_in(el, 0., 0., Duration::ZERO)
}

/// A dialog: a title, an optional description, your content, and a close button.
pub struct Dialog<S> {
    f: Frame<S>,
    close_button: bool,
    bare: Option<(f32, Option<f32>)>,
}

impl<S: 'static> Dialog<S> {
    pub fn new(key: impl Into<String>) -> Self {
        Self {
            f: Frame::new(key.into()),
            close_button: true,
            bare: None,
        }
    }

    frame_setters!();

    /// A bare surface: no padding, no gap and no visible heading (the title only names it), as
    /// wide as `max_w` at most, its top at `top` of the window's height (centred when None).
    pub fn bare(mut self, max_w: f32, top: Option<f32>) -> Self {
        self.bare = Some((max_w, top));
        self
    }

    pub fn close_button(mut self, show: bool) -> Self {
        self.close_button = show;
        self
    }

    /// Pushes the dialog (its scrim and its surface) into `overlays`.
    pub fn build(mut self, overlays: &mut Overlays) {
        let content = self.f.content.take();
        let mut body = self.f.body("dialog", true);
        let (max_w, top) = match self.bare {
            // Only the 1 px border's inset: the content starts inside it (border-box).
            Some((w, top)) => {
                body = body.padding(1.0); // design-literal: the border's width
                (w, top)
            }
            None => {
                // `p-6` inside the 1 px border (border-box).
                body = body
                    .padding(sp(6.) + 1.0)
                    .gap(sp(4.))
                    .children(dialog_heading(
                        self.f.title.as_deref(),
                        self.f.description.as_deref(),
                    ));
                (sp(128.), None)
            }
        };
        body = body.children(content);
        if self.close_button {
            body = body.child(close_x(format!("{}-close", self.f.key), self.f.close()));
        }
        if self.bare.is_some() {
            body = body.clip_rounded(theme::px(Token::RadiusXl));
        }
        let body = style::with_shadow(
            body.w_full()
                .max_w(max_w)
                .radius(theme::px(Token::RadiusXl))
                .border(1.0, theme::c(Token::Border)),
            Token::ShadowOverlay,
        );
        let mut frame = window_frame().items_center().child(self.f.scrim());
        frame = match top {
            Some(share) => frame
                .justify_start()
                .child(rune::el().h_frac(share))
                .child(body),
            None => frame.justify_center().child(body),
        };
        self.f.mount(fade_in(frame), overlays);
    }
}

/// A question that needs an answer: Cancel or the action. An outside press does not close it.
pub struct AlertDialog<S> {
    f: Frame<S>,
    action: String,
    cancel: String,
    destructive: bool,
    on_action: Option<Answer<S>>,
}

impl<S: 'static> AlertDialog<S> {
    pub fn new(key: impl Into<String>) -> Self {
        Self {
            f: Frame::new(key.into()),
            action: "Continue".into(),
            cancel: "Cancel".into(),
            destructive: false,
            on_action: None,
        }
    }

    frame_setters!();

    /// The label of the answer that does something.
    pub fn action(mut self, label: impl Into<String>) -> Self {
        self.action = label.into();
        self
    }

    pub fn cancel(mut self, label: impl Into<String>) -> Self {
        self.cancel = label.into();
        self
    }

    /// The action destroys something: it takes the destructive button.
    pub fn destructive(mut self) -> Self {
        self.destructive = true;
        self
    }

    /// Runs after the alert has closed, so a surface it opens keeps focus.
    pub fn on_action(mut self, f: impl Fn(&mut S) + 'static) -> Self {
        self.on_action = Some(Rc::new(move |s, _| f(s)));
        self
    }

    /// [`Self::on_action`] with the change's transaction.
    pub fn on_action_tx(mut self, f: impl Fn(&mut S, &mut Tx) + 'static) -> Self {
        self.on_action = Some(Rc::new(f));
        self
    }

    /// Pushes the alert (its scrim and its surface) into `overlays`.
    pub fn build(mut self, overlays: &mut Overlays) {
        let content = self.f.content.take();
        let key = self.f.key.clone();
        let cancel = self.f.close();
        let close = self.f.close();
        let act = self.on_action.clone();
        let footer = rune::row()
            .justify_end()
            .gap(sp(2.))
            .child(
                Button::new(self.cancel.clone())
                    .key(format!("{key}-cancel"))
                    .variant(ButtonVariant::Outline)
                    .on_press_tx(cancel)
                    .build(),
            )
            .child(
                Button::new(self.action.clone())
                    .key(format!("{key}-action"))
                    .variant(if self.destructive {
                        ButtonVariant::Destructive
                    } else {
                        ButtonVariant::Default
                    })
                    .on_press_tx(move |s: &mut S, tx: &mut Tx| {
                        close(s, tx);
                        if let Some(f) = &act {
                            f(s, tx);
                        }
                    })
                    .build(),
            );
        let body = self
            .f
            .body("alertdialog", false)
            .padding(sp(6.))
            .gap(sp(4.))
            .children(dialog_heading(
                self.f.title.as_deref(),
                self.f.description.as_deref(),
            ))
            .children(content)
            .child(footer);
        let body = style::with_shadow(
            body.w_full()
                .max_w(sp(128.))
                .radius(theme::px(Token::RadiusXl))
                .border(1.0, theme::c(Token::Border)),
            Token::ShadowOverlay,
        );
        let frame = window_frame()
            .items_center()
            .justify_center()
            .child(self.f.scrim())
            .child(body);
        self.f.mount(fade_in(frame), overlays);
    }
}

/// A panel from one side of the window.
pub struct Sheet<S> {
    f: Frame<S>,
    side: SheetSide,
    width: Token,
}

impl<S: 'static> Sheet<S> {
    pub fn new(key: impl Into<String>, side: SheetSide) -> Self {
        Self {
            f: Frame::new(key.into()),
            side,
            width: Token::SheetW,
        }
    }

    frame_setters!();

    /// A left or right sheet's width (`--sheet-w` by default; the time report's is `--sheet-w-lg`).
    pub fn width(mut self, width: Token) -> Self {
        self.width = width;
        self
    }

    /// Pushes the sheet (its scrim and its panel) into `overlays`.
    pub fn build(mut self, overlays: &mut Overlays) {
        let content = self.f.content.take();
        let w = theme::px(self.width);
        let edge = theme::c(Token::Border);
        // sheet.tsx: the content is bare (SheetHeader pads itself).
        let heading = dialog_heading(self.f.title.as_deref(), self.f.description.as_deref())
            .map(|h| rune::col().padding(sp(4.)).child(h));
        // sheet.tsx's ✕ (`absolute top-4 right-4 size-7`, shown by default).
        let close = rune::el()
            .pin(None, Some(sp(4.)), Some(sp(4.)), None)
            .child(
                IconButton::new(IconName::X, "Close")
                    .key(format!("{}-close", self.f.key))
                    .size(IconButtonSize::Sm)
                    .on_press_tx(self.f.close())
                    .build(),
            );
        let body = self
            .f
            .body("dialog", true)
            .gap(sp(4.))
            .children(heading)
            .children(content)
            .child(close);
        // The 1 px edge is inside the box, as CSS's border-box draws it: the content starts after it.
        let body = match self.side {
            SheetSide::Right => body
                .pin(None, Some(0.), Some(0.), Some(0.))
                .w(w)
                .pl(1.) // design-literal: the border's width
                .border_sides([0., 0., 0., 1.], edge),
            SheetSide::Left => body
                .pin(Some(0.), Some(0.), None, Some(0.))
                .w(w)
                .pr(1.) // design-literal: the border's width
                .border_sides([0., 1., 0., 0.], edge),
            SheetSide::Top => body
                .pin(Some(0.), Some(0.), Some(0.), None)
                .pb(1.) // design-literal: the border's width
                .border_sides([0., 0., 1., 0.], edge),
            SheetSide::Bottom => body
                .pin(Some(0.), None, Some(0.), Some(0.))
                .pt(1.) // design-literal: the border's width
                .border_sides([1., 0., 0., 0.], edge),
        };
        let e = sheet_entrance(self.side);
        let shift = if matches!(self.side, SheetSide::Left | SheetSide::Right) {
            w
        } else {
            sp(24.)
        };
        let (dx, dy) = match e.from {
            Some(SheetSide::Right) => (shift, 0.),
            Some(SheetSide::Left) => (-shift, 0.),
            Some(SheetSide::Top) => (0., -shift),
            Some(SheetSide::Bottom) => (0., shift),
            None => (0., 0.),
        };
        let body = slide_in(
            style::with_shadow(body, Token::ShadowLg),
            dx,
            dy,
            e.movement,
        );
        let frame = window_frame().child(fade_in(self.f.scrim())).child(body);
        self.f.mount(frame, overlays);
    }
}
