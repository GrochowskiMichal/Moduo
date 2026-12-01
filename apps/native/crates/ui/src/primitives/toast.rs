//! Toasts (`sonner.tsx`, `undo-toast.tsx`): a host at the bottom right of every window. Toasts
//! stack with the newest nearest the corner, leave after their time (held while the pointer is
//! over them), and carry an optional action. They draw above the modal layer and a press on one
//! never counts as outside a dialog. Call `toast(cx, …)` or `undo_toast(cx, …)` from anywhere.

use std::rc::Rc;
use std::time::Duration;

use gpui_kit::TestSupportExt as _;
use gpui_kit::{
    anchored, canvas, deferred, div, point, prelude::*, Animation, AnimationExt as _, App, Context,
    ElementId, Entity, Global, SharedString, Window,
};
use moduo_tokens::Token;

use super::{Button, ButtonSize, ButtonVariant};
use crate::icon::{Icon, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family};
use crate::{style, theme};

/// How long a toast stays (sonner's default).
pub const TOAST_DURATION: Duration = Duration::from_millis(4000);
/// The one undo window (`UNDO_TOAST_MS`).
pub const UNDO_TOAST_DURATION: Duration = Duration::from_millis(8000);
/// How many toasts show at once (sonner's `visibleToasts`).
const VISIBLE: usize = 3;
const TICK: Duration = Duration::from_millis(100);

type Action = Rc<dyn Fn(&mut gpui_kit::Window, &mut App)>;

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
#[derive(Clone)]
pub struct Toast {
    id: Option<SharedString>,
    title: SharedString,
    description: Option<SharedString>,
    kind: ToastKind,
    action: Option<(SharedString, Action)>,
    duration: Duration,
}

impl Toast {
    pub fn new(title: impl Into<SharedString>) -> Self {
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
    pub fn id(mut self, id: impl Into<SharedString>) -> Self {
        self.id = Some(id.into());
        self
    }

    pub fn description(mut self, text: impl Into<SharedString>) -> Self {
        self.description = Some(text.into());
        self
    }

    pub fn kind(mut self, kind: ToastKind) -> Self {
        self.kind = kind;
        self
    }

    /// A button in the toast; pressing it runs `f` once and dismisses the toast.
    pub fn action(
        mut self,
        label: impl Into<SharedString>,
        f: impl Fn(&mut gpui_kit::Window, &mut App) + 'static,
    ) -> Self {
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
pub struct ToastId(SharedString);

impl ToastId {
    pub fn element_id(&self) -> SharedString {
        self.0.clone()
    }

    pub fn dismiss(&self, cx: &mut App) {
        let id = self.0.clone();
        store(cx).update(cx, |s, cx| {
            s.remove(&id);
            cx.notify();
        });
    }
}

struct Item {
    toast: Toast,
    id: SharedString,
    remaining: Duration,
}

#[derive(Default)]
pub struct ToastState {
    items: Vec<Item>,
    next: usize,
    hovered: bool,
    ticking: bool,
}

impl ToastState {
    fn remove(&mut self, id: &SharedString) {
        self.items.retain(|i| i.id != *id);
        if self.items.is_empty() {
            self.hovered = false;
        }
    }
}

struct ToastStore(Entity<ToastState>);
impl Global for ToastStore {}

fn store(cx: &mut App) -> Entity<ToastState> {
    if !cx.has_global::<ToastStore>() {
        let state = cx.new(|_| ToastState::default());
        cx.set_global(ToastStore(state));
    }
    cx.global::<ToastStore>().0.clone()
}

/// Shows a toast in every window.
pub fn toast(cx: &mut App, toast: Toast) -> ToastId {
    let state = store(cx);
    let (id, start) = state.update(cx, |s, cx| {
        let id = toast.id.clone().unwrap_or_else(|| {
            s.next += 1;
            SharedString::from(format!("toast-{}", s.next))
        });
        s.items.retain(|i| i.id != id);
        s.items.push(Item {
            remaining: toast.duration,
            toast,
            id: id.clone(),
        });
        cx.notify();
        let start = !s.ticking;
        s.ticking = true;
        (id, start)
    });
    if start {
        let clock = state.clone();
        cx.spawn(async move |cx| loop {
            cx.background_executor().timer(TICK).await;
            let done = cx.update(|cx| {
                clock.update(cx, |s, cx| {
                    if !s.hovered {
                        for i in &mut s.items {
                            i.remaining = i.remaining.saturating_sub(TICK);
                        }
                        let before = s.items.len();
                        s.items.retain(|i| !i.remaining.is_zero());
                        if s.items.len() != before {
                            if s.items.is_empty() {
                                s.hovered = false;
                            }
                            cx.notify();
                        }
                    }
                    if s.items.is_empty() {
                        s.ticking = false;
                    }
                    !s.ticking
                })
            });
            if done {
                break;
            }
        })
        .detach();
    }
    ToastId(id)
}

/// The neutral toast with Undo for the undo window: the app's one soft-destructive grammar.
pub fn undo_toast(
    cx: &mut App,
    title: impl Into<SharedString>,
    on_undo: impl Fn(&mut gpui_kit::Window, &mut App) + 'static,
) -> ToastId {
    toast(
        cx,
        Toast::new(title)
            .action("Undo", on_undo)
            .duration(UNDO_TOAST_DURATION),
    )
}

/// Draws the toasts in one window (a root plugin).
pub struct ToastLayer {
    state: Entity<ToastState>,
}

impl gpui_kit::base::RootPlugin for ToastLayer {}

pub(crate) fn init(cx: &mut App) {
    store(cx);
    gpui_kit::base::Root::register_plugin::<ToastLayer>(cx, |_, cx| {
        let state = store(cx);
        cx.observe(&state, |_, _, cx| cx.notify()).detach();
        ToastLayer { state }
    });
}

fn card(item: &Item, state: &Entity<ToastState>, cx: &App) -> impl IntoElement {
    let t = &item.toast;
    let fg = theme::color(
        cx,
        match t.kind {
            ToastKind::Default => Token::PopoverForeground,
            ToastKind::Success => Token::Success,
            ToastKind::Error => Token::Destructive,
        },
    );
    let icon = match t.kind {
        ToastKind::Default => None,
        ToastKind::Success => Some(IconName::CircleCheck),
        ToastKind::Error => Some(IconName::OctagonX),
    };
    let hover = state.clone();
    let mut el = div()
        .id(ElementId::Name(item.id.clone()))
        .test_support()
        .occlude()
        .w(sp(89.))
        .flex()
        .items_start()
        .gap(sp(1.5))
        .p(sp(4.))
        .rounded(theme::px(cx, Token::RadiusMd))
        .border_1()
        .border_color(theme::color(cx, Token::Border))
        .bg(theme::color(cx, Token::Popover))
        .shadow(style::shadow(cx, Token::ShadowLg))
        .text_color(fg)
        .on_hover(move |hovered, _, cx| {
            hover.update(cx, |s, _| s.hovered = *hovered);
        })
        .children(icon.map(|i| Icon::new(i).size(IconSize::Sm)))
        .child(
            div()
                .flex_1()
                .flex()
                .flex_col()
                .gap(sp(0.5))
                .child(
                    text::font(
                        div(),
                        Family::Sans,
                        Token::TextSm,
                        Token::FontWeightMedium,
                        cx,
                    )
                    .child(t.title.clone()),
                )
                .children(t.description.clone().map(|d| {
                    text::font(
                        div(),
                        Family::Sans,
                        Token::TextSm,
                        Token::FontWeightRegular,
                        cx,
                    )
                    .text_color(theme::color(cx, Token::MutedForeground))
                    .child(d)
                })),
        );
    if let Some((label, f)) = t.action.clone() {
        let dismiss = state.clone();
        let id = item.id.clone();
        el = el.child(
            Button::new(ElementId::Name(format!("{}-action", item.id).into()), label)
                .size(ButtonSize::Sm)
                .variant(ButtonVariant::Secondary)
                .on_click(move |window, cx| {
                    let present = dismiss.read(cx).items.iter().any(|i| i.id == id);
                    if !present {
                        return;
                    }
                    dismiss.update(cx, |s, cx| {
                        s.remove(&id);
                        cx.notify();
                    });
                    f(window, cx);
                }),
        );
    }
    el
}

impl Render for ToastLayer {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let items = &self.state.read(cx).items;
        if items.is_empty() {
            super::modal::set_pass_through(window, cx, Vec::new());
            return div().into_any_element();
        }
        let start = items.len().saturating_sub(VISIBLE);
        let fade = theme::duration(cx, Token::MotionFade);
        let spec = crate::motion::spec(crate::motion::Pattern::Panel, theme::tokens(cx));
        let shift = gpui_kit::px(spec.shift_from);
        let cards: Vec<_> = items[start..]
            .iter()
            .map(|item| {
                let id = ElementId::Name(format!("{}-enter", item.id).into());
                div()
                    .relative()
                    .child(card(item, &self.state, cx))
                    .with_animation(id, Animation::new(fade.max(spec.movement)), move |el, t| {
                        el.opacity(t).top(shift * (1.0 - t))
                    })
            })
            .collect();
        let viewport = window.viewport_size();
        let column = div()
            .flex()
            .flex_col()
            .gap(sp(2.))
            .relative()
            .children(cards)
            .child(
                canvas(
                    |bounds, window, cx| super::modal::set_pass_through(window, cx, vec![bounds]),
                    |_, _, _, _| {},
                )
                .absolute()
                .inset_0()
                .size_full(),
            );
        let priority = theme::tokens(cx).number(Token::ZToast).unwrap_or(90.0) as usize;
        deferred(
            anchored().position(point(sp(0.), sp(0.))).child(
                div()
                    .w(viewport.width)
                    .h(viewport.height)
                    .flex()
                    .flex_col()
                    .justify_end()
                    .items_end()
                    .p(sp(4.))
                    .child(column),
            ),
        )
        .with_priority(priority)
        .into_any_element()
    }
}
