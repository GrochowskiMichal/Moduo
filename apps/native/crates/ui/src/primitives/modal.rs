//! The modal layer (`dialog.tsx`, `alert-dialog.tsx`, `sheet.tsx`): Dialog, AlertDialog and Sheet on
//! one stack. Each surface has a scrim, keeps focus inside (the kit's focus trap), and closes on
//! Esc, the topmost only. Focus goes back to what opened it. A press outside closes a Dialog or a
//! Sheet, never an AlertDialog, which needs an answer. Floating surfaces opened inside a modal
//! (menus, popovers) draw above it.
//!
//! The stack lives in a root plugin, so every window opened through `open_window` hosts it. Open
//! with `open_dialog` / `open_alert` / `open_sheet`; each returns a `ModalHandle` with `close()`.
//! Nothing ever waits on a modal: answers arrive as callbacks.

use std::rc::Rc;
use std::time::Duration;

use gpui_kit::TestSupportExt as _;
use gpui_kit::{
    canvas, div, prelude::*, Animation, AnimationExt as _, AnyElement, App, Bounds, Context,
    ElementId, Entity, FocusHandle, KeyDownEvent, MouseButton, MouseDownEvent, Pixels, Point, Role,
    SharedString, WeakEntity, Window,
};
use moduo_tokens::Token;

use super::{Button, ButtonSize, ButtonVariant};
use crate::icon::IconName;
use crate::space::sp;
use crate::text::{self, Family};
use crate::{style, theme};

type Content = Rc<dyn Fn(&ModalHandle, &mut Window, &mut App) -> AnyElement>;
type Answer = Rc<dyn Fn(&mut Window, &mut App)>;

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

pub fn sheet_entrance(side: SheetSide, cx: &App) -> SheetEntrance {
    let movement = theme::duration(cx, Token::MotionSlower);
    let fade = theme::duration(cx, Token::MotionFade);
    SheetEntrance {
        from: (!movement.is_zero()).then_some(side),
        movement,
        fade,
    }
}

#[derive(Clone)]
enum Kind {
    Dialog,
    /// A bare dialog (`p-0 gap-0`, no visible heading): its max width, and its top as a share of
    /// the window's height (`top-[12%] translate-y-0`), or centred when None.
    Bare(Pixels, Option<f32>),
    Alert {
        action: SharedString,
        cancel: SharedString,
        destructive: bool,
        on_action: Option<Answer>,
    },
    /// The side, and the token its width (left, right) comes from.
    Sheet(SheetSide, Token),
}

/// A dialog: a title, an optional description, your content, and a close button.
pub struct Dialog {
    id: SharedString,
    title: Option<SharedString>,
    description: Option<SharedString>,
    content: Option<Content>,
    close_button: bool,
    bare: Option<(Pixels, Option<f32>)>,
}

impl Dialog {
    pub fn new(id: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            title: None,
            description: None,
            content: None,
            close_button: true,
            bare: None,
        }
    }

    /// A bare surface: no padding, no gap and no visible heading (the title only names it), as
    /// wide as `max_w` at most, its top at `top` of the window's height (centred when None).
    pub fn bare(mut self, max_w: Pixels, top: Option<f32>) -> Self {
        self.bare = Some((max_w, top));
        self.close_button = false;
        self
    }

    pub fn title(mut self, title: impl Into<SharedString>) -> Self {
        self.title = Some(title.into());
        self
    }

    pub fn description(mut self, text: impl Into<SharedString>) -> Self {
        self.description = Some(text.into());
        self
    }

    /// The body, drawn every frame; the handle closes the dialog.
    pub fn content(
        mut self,
        f: impl Fn(&ModalHandle, &mut Window, &mut App) -> AnyElement + 'static,
    ) -> Self {
        self.content = Some(Rc::new(f));
        self
    }

    pub fn close_button(mut self, show: bool) -> Self {
        self.close_button = show;
        self
    }
}

/// A question that needs an answer: Cancel or the action. An outside press does not close it.
pub struct AlertDialog {
    id: SharedString,
    title: Option<SharedString>,
    description: Option<SharedString>,
    action: SharedString,
    cancel: SharedString,
    destructive: bool,
    on_action: Option<Answer>,
}

impl AlertDialog {
    pub fn new(id: impl Into<SharedString>) -> Self {
        Self {
            id: id.into(),
            title: None,
            description: None,
            action: "Continue".into(),
            cancel: "Cancel".into(),
            destructive: false,
            on_action: None,
        }
    }

    pub fn title(mut self, title: impl Into<SharedString>) -> Self {
        self.title = Some(title.into());
        self
    }

    pub fn description(mut self, text: impl Into<SharedString>) -> Self {
        self.description = Some(text.into());
        self
    }

    /// The label of the answer that does something.
    pub fn action(mut self, label: impl Into<SharedString>) -> Self {
        self.action = label.into();
        self
    }

    pub fn cancel(mut self, label: impl Into<SharedString>) -> Self {
        self.cancel = label.into();
        self
    }

    /// The action destroys something: it takes the destructive button.
    pub fn destructive(mut self) -> Self {
        self.destructive = true;
        self
    }

    /// Runs after the alert has closed, so a surface it opens keeps focus.
    pub fn on_action(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self {
        self.on_action = Some(Rc::new(f));
        self
    }
}

/// A panel from one side of the window.
pub struct Sheet {
    id: SharedString,
    side: SheetSide,
    width: Token,
    title: Option<SharedString>,
    description: Option<SharedString>,
    content: Option<Content>,
}

impl Sheet {
    /// A left or right sheet's width (`--sheet-w` by default; the time report's is `--sheet-w-lg`).
    pub fn width(mut self, width: Token) -> Self {
        self.width = width;
        self
    }

    pub fn new(id: impl Into<SharedString>, side: SheetSide) -> Self {
        Self {
            id: id.into(),
            side,
            width: Token::SheetW,
            title: None,
            description: None,
            content: None,
        }
    }

    pub fn title(mut self, title: impl Into<SharedString>) -> Self {
        self.title = Some(title.into());
        self
    }

    pub fn description(mut self, text: impl Into<SharedString>) -> Self {
        self.description = Some(text.into());
        self
    }

    pub fn content(
        mut self,
        f: impl Fn(&ModalHandle, &mut Window, &mut App) -> AnyElement + 'static,
    ) -> Self {
        self.content = Some(Rc::new(f));
        self
    }
}

struct Modal {
    key: usize,
    id: SharedString,
    kind: Kind,
    title: Option<SharedString>,
    description: Option<SharedString>,
    content: Option<Content>,
    close_button: bool,
    host: FocusHandle,
    inner: FocusHandle,
    restore: Option<FocusHandle>,
}

/// One open modal; `close` takes it off the stack and gives focus back.
#[derive(Clone)]
pub struct ModalHandle {
    key: usize,
    layer: WeakEntity<ModalLayer>,
}

impl ModalHandle {
    pub fn close(&self, window: &mut Window, cx: &mut App) {
        if let Some(layer) = self.layer.upgrade() {
            close(&layer, self.key, window, cx);
        }
    }

    pub fn is_open(&self, cx: &App) -> bool {
        self.layer
            .upgrade()
            .is_some_and(|l| l.read(cx).stack.iter().any(|m| m.key == self.key))
    }
}

/// The window's modal stack (a root plugin).
#[derive(Default)]
pub struct ModalLayer {
    stack: Vec<Modal>,
    next: usize,
    /// Regions whose presses never count as outside a modal (the toast host, NF-15).
    pass_through: Vec<Bounds<Pixels>>,
}

impl ModalLayer {
    /// Replaces the regions a press may land in without closing a modal.
    pub fn set_pass_through(&mut self, regions: Vec<Bounds<Pixels>>) {
        self.pass_through = regions;
    }

    fn passes_through(&self, at: Point<Pixels>) -> bool {
        self.pass_through.iter().any(|b| b.contains(&at))
    }
}

impl gpui_kit::base::RootPlugin for ModalLayer {}

/// Sets the regions in this window whose presses never count as outside a modal.
pub(crate) fn set_pass_through(window: &Window, cx: &mut App, regions: Vec<Bounds<Pixels>>) {
    if let Some(layer) = layer(window, cx) {
        layer.update(cx, |l, _| l.pass_through = regions);
    }
}

pub(crate) fn init(cx: &mut App) {
    gpui_kit::base::Root::register_plugin::<ModalLayer>(cx, |_, _| ModalLayer::default());
}

fn layer(window: &Window, cx: &App) -> Option<Entity<ModalLayer>> {
    window
        .root::<gpui_kit::base::Root>()
        .flatten()
        .and_then(|root| root.read(cx).plugin::<ModalLayer>())
}

fn close(layer: &Entity<ModalLayer>, key: usize, window: &mut Window, cx: &mut App) {
    let restore = layer.update(cx, |l, cx| {
        let ix = l.stack.iter().position(|m| m.key == key)?;
        let m = l.stack.remove(ix);
        cx.notify();
        Some(m.restore)
    });
    if let Some(Some(restore)) = restore {
        restore.focus(window, cx);
    }
    window.refresh();
}

#[allow(clippy::too_many_arguments)]
fn push(
    id: SharedString,
    kind: Kind,
    title: Option<SharedString>,
    description: Option<SharedString>,
    content: Option<Content>,
    close_button: bool,
    window: &mut Window,
    cx: &mut App,
) -> ModalHandle {
    let Some(layer) = layer(window, cx) else {
        // A window without the root host cannot show a modal.
        return ModalHandle {
            key: usize::MAX,
            layer: WeakEntity::new_invalid(),
        };
    };
    let restore = window.focused(cx);
    let inner = cx.focus_handle();
    let key = layer.update(cx, |l, cx| {
        let key = l.next;
        l.next += 1;
        l.stack.push(Modal {
            key,
            id,
            kind,
            title,
            description,
            content,
            close_button,
            host: cx.focus_handle(),
            inner: inner.clone(),
            restore,
        });
        cx.notify();
        key
    });
    // Focus moves in once the surface is drawn.
    window.defer(cx, move |window, cx| inner.focus(window, cx));
    window.refresh();
    ModalHandle {
        key,
        layer: layer.downgrade(),
    }
}

/// Opens a dialog on top of the window's modal stack.
pub fn open_dialog(window: &mut Window, cx: &mut App, dialog: Dialog) -> ModalHandle {
    push(
        dialog.id,
        match dialog.bare {
            Some((w, top)) => Kind::Bare(w, top),
            None => Kind::Dialog,
        },
        dialog.title,
        dialog.description,
        dialog.content,
        dialog.close_button,
        window,
        cx,
    )
}

/// Opens an alert dialog: Cancel or the action, nothing else closes it but Esc.
pub fn open_alert(window: &mut Window, cx: &mut App, alert: AlertDialog) -> ModalHandle {
    push(
        alert.id,
        Kind::Alert {
            action: alert.action,
            cancel: alert.cancel,
            destructive: alert.destructive,
            on_action: alert.on_action,
        },
        alert.title,
        alert.description,
        None,
        false,
        window,
        cx,
    )
}

/// Opens a sheet from one side.
pub fn open_sheet(window: &mut Window, cx: &mut App, sheet: Sheet) -> ModalHandle {
    push(
        sheet.id,
        Kind::Sheet(sheet.side, sheet.width),
        sheet.title,
        sheet.description,
        sheet.content,
        true,
        window,
        cx,
    )
}

/// A dialog's header (`DialogHeader`: `DialogTitle` over `DialogDescription`), for a body that
/// draws its own because its words change with its step.
pub fn dialog_heading(
    title: Option<SharedString>,
    description: Option<SharedString>,
    cx: &App,
) -> Option<AnyElement> {
    if title.is_none() && description.is_none() {
        return None;
    }
    Some(
        div()
            .flex()
            .flex_col()
            .gap(sp(2.))
            .children(title.map(|t| {
                text::font(
                    div(),
                    Family::Display,
                    Token::TextLg,
                    Token::FontWeightRegular,
                    cx,
                )
                .line_height(text::snug_line(Token::TextLg, cx))
                .text_color(theme::color(cx, Token::Foreground))
                .child(text::Text::new(t))
            }))
            .children(description.map(|d| {
                text::font(
                    div(),
                    Family::Sans,
                    Token::TextSm,
                    Token::FontWeightRegular,
                    cx,
                )
                .text_color(theme::color(cx, Token::MutedForeground))
                .child(text::Text::new(d))
            }))
            .into_any_element(),
    )
}

impl Render for ModalLayer {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let me = cx.entity();
        let top = self.stack.len().saturating_sub(1);
        let modals: Vec<_> = self
            .stack
            .iter()
            .map(|m| {
                (
                    m.key,
                    m.id.clone(),
                    m.kind.clone(),
                    m.title.clone(),
                    m.description.clone(),
                    m.content.clone(),
                    m.close_button,
                    m.host.clone(),
                    m.inner.clone(),
                )
            })
            .collect();
        let mut root = div();
        for (ix, (key, id, kind, title, description, content, close_button, host, inner)) in
            modals.into_iter().enumerate()
        {
            let handle = ModalHandle {
                key,
                layer: me.downgrade(),
            };
            root = root.child(surface(
                ix,
                ix == top,
                &me,
                handle,
                Parts {
                    id,
                    kind,
                    title,
                    description,
                    content,
                    close_button,
                    host,
                    inner,
                },
                window,
                cx,
            ));
        }
        root
    }
}

struct Parts {
    id: SharedString,
    kind: Kind,
    title: Option<SharedString>,
    description: Option<SharedString>,
    content: Option<Content>,
    close_button: bool,
    host: FocusHandle,
    inner: FocusHandle,
}

fn surface(
    ix: usize,
    topmost: bool,
    me: &Entity<ModalLayer>,
    handle: ModalHandle,
    p: Parts,
    window: &mut Window,
    cx: &mut Context<ModalLayer>,
) -> AnyElement {
    let closable_outside = !matches!(p.kind, Kind::Alert { .. });
    let outside = me.clone();
    let outside_handle = handle.clone();
    let scrim = div()
        .id(ElementId::Name(format!("{}-scrim", p.id).into()))
        .test_support()
        .absolute()
        .inset_0()
        .bg(theme::color(cx, Token::Scrim))
        .on_mouse_down(MouseButton::Left, move |e: &MouseDownEvent, window, cx| {
            cx.stop_propagation();
            if !topmost || !closable_outside || outside.read(cx).passes_through(e.position) {
                return;
            }
            outside_handle.close(window, cx);
        });

    let is_sheet = matches!(p.kind, Kind::Sheet(..));
    let is_bare = matches!(p.kind, Kind::Bare(..));
    let esc = handle.clone();
    // A sheet's frame keeps its id and its place while the panel slides in inside it.
    let body_id = if is_sheet {
        ElementId::Name(format!("{}-slide", p.id).into())
    } else {
        ElementId::Name(p.id.clone())
    };
    let mut body = div()
        .id(body_id)
        .test_support()
        .role(if closable_outside {
            Role::Dialog
        } else {
            Role::AlertDialog
        })
        .when_some(p.title.clone(), |el, t| el.aria_label(t))
        .track_focus(&p.inner)
        .occlude()
        .relative()
        .flex()
        .flex_col()
        .when(!is_bare, |el| el.gap(sp(4.)))
        // sheet.tsx: the content is bare (SheetHeader pads itself); dialog.tsx pads p-6.
        .when(!is_sheet && !is_bare, |el| el.p(sp(6.)))
        .when(is_bare, |el| el.overflow_hidden())
        .bg(theme::color(cx, Token::Card))
        .text_color(theme::color(cx, Token::CardForeground))
        .border_color(theme::color(cx, Token::Border))
        .on_key_down(move |e: &KeyDownEvent, window, cx| {
            if e.keystroke.key == "escape" && !e.keystroke.modifiers.modified() {
                cx.stop_propagation();
                esc.close(window, cx);
            }
        })
        .children(
            (!is_bare)
                .then(|| dialog_heading(p.title.clone(), p.description.clone(), cx))
                .flatten()
                .map(|h| {
                    if is_sheet {
                        div().p(sp(4.)).child(h).into_any_element()
                    } else {
                        h
                    }
                }),
        );
    if let Some(content) = &p.content {
        body = body.child(content(&handle, window, cx));
    }
    if let Kind::Alert {
        action,
        cancel,
        destructive,
        on_action,
    } = &p.kind
    {
        let cancel_handle = handle.clone();
        let act_handle = handle.clone();
        let on_action = on_action.clone();
        body = body.child(
            div()
                .flex()
                .justify_end()
                .gap(sp(2.))
                .child(
                    Button::new(
                        ElementId::Name(format!("{}-cancel", p.id).into()),
                        cancel.clone(),
                    )
                    .variant(ButtonVariant::Outline)
                    .on_click(move |window, cx| cancel_handle.close(window, cx)),
                )
                .child(
                    Button::new(
                        ElementId::Name(format!("{}-action", p.id).into()),
                        action.clone(),
                    )
                    .variant(if *destructive {
                        ButtonVariant::Destructive
                    } else {
                        ButtonVariant::Default
                    })
                    .on_click(move |window, cx| {
                        act_handle.close(window, cx);
                        if let Some(f) = on_action.clone() {
                            window.defer(cx, move |window, cx| f(window, cx));
                        }
                    }),
                ),
        );
    }
    if p.close_button {
        let close_handle = handle.clone();
        body = body.child(
            div().absolute().top(sp(4.)).right(sp(4.)).child(
                Button::icon(
                    ElementId::Name(format!("{}-close", p.id).into()),
                    IconName::X,
                    "Close",
                )
                .size(ButtonSize::IconSm)
                .on_click(move |window, cx| close_handle.close(window, cx)),
            ),
        );
    }

    let kit = gpui_kit::base::Dialog::new(cx)
        .open(true)
        .layer(ix, topmost)
        .focus_handle(p.host.clone())
        .close_on_escape(false)
        .close_on_backdrop_press(false)
        .backdrop(scrim);
    let anim_id = ElementId::Name(format!("{}-enter", p.id).into());
    match p.kind {
        Kind::Sheet(side, width) => {
            let w = theme::px(cx, width);
            let e = sheet_entrance(side, cx);
            let edge = theme::color(cx, Token::Border);
            let body = body
                .bg(theme::color(cx, Token::Card))
                .shadow(style::shadow(cx, Token::ShadowLg));
            let body = match side {
                SheetSide::Right => body.h_full().w(w).border_l_1(),
                SheetSide::Left => body.h_full().w(w).border_r_1(),
                SheetSide::Top => body.w_full().border_b_1(),
                SheetSide::Bottom => body.w_full().border_t_1(),
            }
            .border_color(edge);
            let shift = if matches!(side, SheetSide::Left | SheetSide::Right) {
                w
            } else {
                sp(24.)
            };
            // Test hands press a sheet the frame it opens, so test builds (and parity captures,
            // which run with motion reduced anyway) only fade it in.
            let (dur, from) = if e.from.is_some() && !cfg!(feature = "test-support") {
                (e.movement, e.from)
            } else {
                (e.fade, None)
            };
            let body =
                body.relative()
                    .with_animation(anim_id, Animation::new(dur), move |el, t| {
                        let off = shift * (1.0 - t);
                        let el = el.opacity(t);
                        match from {
                            Some(SheetSide::Right) => el.left(off),
                            Some(SheetSide::Left) => el.left(-off),
                            Some(SheetSide::Top) => el.top(-off),
                            Some(SheetSide::Bottom) => el.top(off),
                            None => el,
                        }
                    });
            let frame = div()
                .id(ElementId::Name(p.id.clone()))
                .test_support()
                .flex()
                .flex_none();
            let frame = match side {
                SheetSide::Left | SheetSide::Right => frame.h_full().w(w),
                SheetSide::Top | SheetSide::Bottom => frame.w_full(),
            };
            let kit = kit.popup(frame.child(body));
            match side {
                SheetSide::Right => kit.items_stretch().justify_end(),
                SheetSide::Left => kit.items_stretch().justify_start(),
                SheetSide::Top => kit.flex_col().items_stretch().justify_start(),
                SheetSide::Bottom => kit.flex_col().items_stretch().justify_end(),
            }
            .into_any_element()
        }
        _ => {
            let (max_w, top) = match p.kind {
                Kind::Bare(w, top) => (w, top),
                _ => (sp(128.), None),
            };
            let fade = theme::duration(cx, Token::MotionFade);
            let body = body
                .w_full()
                .max_w(max_w)
                .rounded(theme::px(cx, Token::RadiusXl))
                .border_1()
                .shadow(style::shadow(cx, Token::ShadowOverlay));
            // A centred dialog's measured height, so its top can land where Chromium paints it.
            let height = window.use_keyed_state(
                ElementId::Name(format!("{}-height", p.id).into()),
                cx,
                |_, _| 0f32,
            );
            let measured = *height.read(cx);
            let probe = canvas(
                move |b, _, cx| {
                    let v = f32::from(b.size.height);
                    if (*height.read(cx) - v).abs() > 0.01 {
                        height.update(cx, |h, cx| {
                            *h = v;
                            cx.notify();
                        });
                    }
                },
                |_, _, _, _| {},
            )
            .absolute()
            .inset_0();
            let body = div()
                .relative()
                .w_full()
                .max_w(max_w)
                .flex()
                .child(body)
                .child(probe)
                .with_animation(anim_id, Animation::new(fade), |el, t| el.opacity(t));
            match top {
                Some(share) => {
                    // Chromium places `top: 12%` at a 1/64 px layout unit, painted on a whole pixel.
                    let y = (f32::from(window.viewport_size().height) * share * 64.).floor() / 64.;
                    kit.popup(body)
                        .flex_col()
                        .items_center()
                        .justify_start()
                        .pt(Pixels::from(y))
                        .into_any_element()
                }
                // `top-1/2 -translate-y-1/2`: Chromium centres at a 1/64 px unit and paints the
                // edges on whole pixels, where GPUI's own centring can land on a half pixel.
                None if measured > 0. => {
                    let vh = f32::from(window.viewport_size().height);
                    kit.popup(body)
                        .flex_col()
                        .items_center()
                        .justify_start()
                        .pt(Pixels::from(((vh - measured) / 2. + 0.5).floor()))
                        .into_any_element()
                }
                None => kit.popup(body).into_any_element(),
            }
        }
    }
}
