//! What follows sign-in (`app-gate.tsx`, `onboarding-page.tsx`): the workspaces load, the last one
//! opens, and a person with none names their first ("Set up your workspace"). Create runs only
//! while the list is still empty and is guarded against a second press.

use std::sync::Arc;

use moduo_supabase::Client;
use moduo_ui::gpui::{
    div, prelude::*, Context, ElementId, Entity, SharedString, Subscription, Window,
};
use moduo_ui::icon::IconSize;
use moduo_ui::mark::ModuoMark;
use moduo_ui::primitives::{Button, ButtonSize, Eyebrow, TextField, TextFieldEvent};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;
use moduo_ui::tokens::Token;

use crate::chrome::{Chrome, ChromeEvent, Person};
use crate::runtime::spawn_io;
use crate::signin::CANNOT_REACH_MESSAGE;
use crate::workspaces::{create_first, load, WorkspaceStore};

enum Stage {
    Loading,
    Onboarding,
    Ready(Entity<Chrome>),
    Failed(SharedString),
}

/// The session ended while loading: back to sign-in.
#[derive(Clone, Copy, Debug)]
pub struct GateSignedOut;

impl moduo_ui::gpui::EventEmitter<GateSignedOut> for WorkspaceGate {}

pub struct WorkspaceGate {
    client: Client,
    user_id: String,
    person: Person,
    store: Arc<WorkspaceStore>,
    stage: Stage,
    _chrome_sub: Option<Subscription>,
    name: Entity<TextField>,
    busy: bool,
    error: Option<SharedString>,
    minimum: Option<String>,
    _sub: Subscription,
}

fn message(e: &moduo_supabase::Error) -> SharedString {
    if e.is_network() {
        CANNOT_REACH_MESSAGE.into()
    } else {
        e.to_string().into()
    }
}

impl WorkspaceGate {
    pub fn new(
        client: Client,
        person: Person,
        store: Arc<WorkspaceStore>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        let name = cx.new(|cx| {
            TextField::single_line("workspace-name", window, cx)
                .placeholder("My workspace")
                .with_value("My workspace", window, cx)
        });
        let sub = cx.subscribe_in(
            &name,
            window,
            |this, field, e: &TextFieldEvent, window, cx| match e {
                TextFieldEvent::Commit(_) if field.read(cx).focus_handle(cx).is_focused(window) => {
                    this.create(window, cx)
                }
                TextFieldEvent::Change(_) if this.error.take().is_some() => cx.notify(),
                _ => {}
            },
        );
        let mut gate = Self {
            client,
            user_id: person.id.clone(),
            person,
            store,
            _chrome_sub: None,
            stage: Stage::Loading,
            name,
            busy: false,
            error: None,
            minimum: None,
            _sub: sub,
        };
        gate.reload(window, cx);
        gate
    }

    /// Whose workspaces these are.
    pub fn user_id(&self) -> &str {
        &self.user_id
    }

    /// The chrome, once a workspace is open.
    pub fn chrome(&self) -> Option<&Entity<Chrome>> {
        match &self.stage {
            Stage::Ready(c) => Some(c),
            _ => None,
        }
    }

    fn reload(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let (client, user, store) = (
            self.client.clone(),
            self.user_id.clone(),
            self.store.clone(),
        );
        let task = spawn_io(cx, async move {
            // The oldest build that may save, read at boot (an unreadable one holds nobody back).
            let min = crate::session::read_min_build(&client).await;
            (min, load(&client, &user, &store).await)
        });
        cx.spawn_in(window, async move |this, cx| {
            let (min, result) = task.await;
            let _ = this.update_in(cx, |s, window, cx| {
                if min.is_some() {
                    s.minimum = min;
                }
                s.stage = match result {
                    Ok(state) if state.selected.is_some() => {
                        let (person, store) = (s.person.clone(), s.store.clone());
                        let chrome =
                            cx.new(|cx| Chrome::new(state, person, Some(store), window, cx));
                        s._chrome_sub = Some(cx.subscribe(&chrome, |_, _, e: &ChromeEvent, cx| {
                            if let ChromeEvent::LogOut = e {
                                cx.emit(GateSignedOut);
                            }
                        }));
                        Stage::Ready(chrome)
                    }
                    Ok(_) => {
                        let focus = s.name.read(cx).focus_handle(cx);
                        window.defer(cx, move |window, cx| focus.focus(window, cx));
                        Stage::Onboarding
                    }
                    Err(moduo_supabase::Error::SignedOut) => {
                        cx.emit(GateSignedOut);
                        Stage::Failed("Signed out.".into())
                    }
                    Err(e) => Stage::Failed(message(&e)),
                };
                cx.notify();
            });
        })
        .detach();
    }

    fn create(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.busy || !matches!(self.stage, Stage::Onboarding) {
            return;
        }
        self.busy = true;
        self.error = None;
        cx.notify();
        let (client, user) = (self.client.clone(), self.user_id.clone());
        let name = self.name.read(cx).value(cx).to_string();
        let task = spawn_io(cx, async move { create_first(&client, &user, &name).await });
        cx.spawn_in(window, async move |this, cx| {
            let result = task.await;
            let _ = this.update_in(cx, |s, window, cx| {
                s.busy = false;
                match result {
                    Ok(_) => s.reload(window, cx),
                    Err(e) => s.error = Some(message(&e)),
                }
                cx.notify();
            });
        })
        .detach();
    }
}

fn labelled(id: &'static str, text: SharedString) -> impl IntoElement + Styled + ParentElement {
    moduo_ui::findable(
        div()
            .id(ElementId::Name(id.into()))
            .aria_label(text.clone()),
    )
    .child(text)
}

impl Render for WorkspaceGate {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        // "Update Moduo" stays above every stage: onboarding's create fails read-only too.
        let strip = self
            .client
            .read_only()
            .then(|| update_strip(self.minimum.as_deref(), cx));
        let body = self.stage_view(cx);
        div()
            .size_full()
            .flex()
            .flex_col()
            .children(strip)
            .child(div().flex_1().min_h_0().child(body))
    }
}

impl WorkspaceGate {
    fn stage_view(&mut self, cx: &mut Context<Self>) -> moduo_ui::gpui::Div {
        let muted = theme::color(cx, Token::MutedForeground);
        let page = div()
            .size_full()
            .flex()
            .items_center()
            .justify_center()
            .bg(theme::color(cx, Token::Background));
        let small = |id: &'static str, t: SharedString, cx: &mut Context<Self>| {
            text::font(
                labelled(id, t),
                Family::Sans,
                Token::TextSm,
                Token::FontWeightRegular,
                cx,
            )
            .text_color(muted)
        };
        match &self.stage {
            Stage::Loading => page.child(small("workspace-loading", "Loading…".into(), cx)),
            Stage::Failed(m) => {
                let retry = cx.entity();
                page.child(
                    div()
                        .flex()
                        .flex_col()
                        .items_center()
                        .gap(sp(3.))
                        .child(small("workspace-error", m.clone(), cx))
                        .child(Button::new("workspace-retry", "Try again").on_click(
                            move |window, cx| {
                                retry.update(cx, |s, cx| {
                                    s.stage = Stage::Loading;
                                    s.reload(window, cx);
                                })
                            },
                        )),
                )
            }
            Stage::Ready(chrome) => div().size_full().child(chrome.clone()),
            Stage::Onboarding => {
                let me = cx.entity();
                let busy = self.busy;
                let card = div()
                    .w_full()
                    .max_w(sp(120.))
                    .px(sp(7.))
                    .py(sp(8.))
                    .rounded(theme::px(cx, Token::RadiusXl))
                    .border_1()
                    .border_color(theme::color(cx, Token::Border))
                    .bg(theme::color(cx, Token::Card))
                    .flex()
                    .flex_col()
                    .gap(sp(4.))
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .items_center()
                            .mb(sp(3.))
                            .child(div().mb(sp(6.)).child(ModuoMark::new(IconSize::Lg)))
                            .child(Eyebrow::new("Welcome to Moduo"))
                            .child(
                                text::font(labelled("onboarding-title", "Set up your workspace".into()).mt(sp(2.)).text_center(), Family::Display, Token::Text3xl, Token::FontWeightSemibold, cx)
                                    .text_color(theme::color(cx, Token::Foreground)),
                            )
                            .child(
                                text::font(
                                    div().mt(sp(2.)).max_w(sp(80.)).text_center().child("A workspace holds your tasks, notes, calendar and contacts. You can rename it any time."),
                                    Family::Sans,
                                    Token::TextSm,
                                    Token::FontWeightRegular,
                                    cx,
                                )
                                .text_color(muted),
                            ),
                    )
                    .child(moduo_ui::primitives::Label::new("Workspace name"))
                    .child(self.name.clone())
                    .child(
                        Button::new("onboarding-continue", if busy { "Creating workspace…" } else { "Continue" })
                            .size(ButtonSize::Lg)
                            .loading(busy)
                            .on_click(move |window, cx| me.update(cx, |s, cx| s.create(window, cx))),
                    )
                    .children(self.error.clone().map(|m| {
                        text::font(
                            labelled("onboarding-error", m)
                                .px(sp(4.))
                                .py(sp(3.))
                                .rounded(theme::px(cx, Token::RadiusMd))
                                .border_1()
                                .border_color(theme::color_alpha(cx, Token::Destructive, 30.0))
                                .bg(theme::color_alpha(cx, Token::Destructive, 10.0))
                                .text_color(theme::color(cx, Token::Destructive)),
                            Family::Sans,
                            Token::TextSm,
                            Token::FontWeightRegular,
                            cx,
                        )
                    }));
                page.child(card)
            }
        }
    }
}

/// "Update Moduo" (`min-build-banner.tsx`): this build may not save. It cannot be dismissed, since
/// every save would fail without it. There is no native updater yet, so it points at the web page.
fn update_strip(minimum: Option<&str>, cx: &mut Context<WorkspaceGate>) -> impl IntoElement {
    let version = moduo_supabase::BUILD_VERSION;
    let newer = minimum
        .map(|m| format!(" ({m} or newer can)"))
        .unwrap_or_default();
    let line: SharedString = format!(
        "Update Moduo. This version ({version}) can't save changes any more{newer}. You can still read everything. Download the latest version from moduo.app."
    )
    .into();
    text::font(
        moduo_ui::findable(div().id("update-strip").aria_label(line.clone()))
            .flex_none()
            .w_full()
            .px(sp(5.))
            .py(sp(2.))
            .border_b_1()
            .border_color(theme::color_alpha(cx, Token::Warning, 30.0))
            .bg(theme::color_alpha(cx, Token::Warning, 15.0))
            .text_color(theme::color(cx, Token::Warning))
            .child(line),
        Family::Sans,
        Token::TextXs,
        Token::FontWeightRegular,
        cx,
    )
}
