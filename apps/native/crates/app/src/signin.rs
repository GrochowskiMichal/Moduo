//! Sign-in (`auth-page.tsx`, `email-auth-panel.tsx`): "Checking your session…", then the email
//! screen or the app. The emailed six-digit code signs in, with the web app's words, its resend
//! countdown and its errors. Offline with a kept session the app opens; offline without one, sign-in
//! says it cannot reach Moduo. Every string here is copied from the React panel, except the
//! network line, which the web leaves to the browser.

use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use moduo_auth::copy::{
    describe_otp_send_error, format_countdown, OtpSendFailure, OTP_RESEND_SECONDS,
    OTP_VALID_MINUTES,
};
use moduo_auth::{Auth, AuthError, Session};
use moduo_ui::gpui::{
    div, prelude::*, Context, ElementId, Entity, SharedString, Subscription, Task, Window,
};
use moduo_ui::icon::{IconName, IconSize};
use moduo_ui::mark::ModuoMark;
use moduo_ui::primitives::{Button, ButtonSize, ButtonVariant, TextField, TextFieldEvent};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;
use moduo_ui::tokens::Token;

use crate::runtime::spawn_io;

/// What sign-in says when the request never reached Moduo.
pub const CANNOT_REACH_MESSAGE: &str = "Can't reach Moduo. Check your connection and try again.";

/// Where sign-in is.
#[derive(Clone, Debug)]
pub enum Screen {
    Restoring,
    Email,
    Code,
    /// Signed in: the workspace list decides what comes next (NF-27).
    Done(Session),
}

/// Sign-in finished: the session to open the app with.
#[derive(Clone, Debug)]
pub struct SignedIn(pub Session);

impl moduo_ui::gpui::EventEmitter<SignedIn> for SignIn {}

pub struct SignIn {
    auth: Arc<Auth>,
    screen: Screen,
    email: Entity<TextField>,
    code: Entity<TextField>,
    code_len: usize,
    /// The code sent last for checking: a different six digits arriving whole verifies.
    last_tried: Option<String>,
    busy: bool,
    error: Option<SharedString>,
    /// The address the last code went to and when another may be asked for.
    last_send: Option<(String, Instant)>,
    sent_at: Option<i64>,
    _ticker: Option<Task<()>>,
    _subs: Vec<Subscription>,
}

fn unix_now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() as i64)
}

impl SignIn {
    pub fn new(auth: Arc<Auth>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let email = cx.new(|cx| {
            TextField::single_line("signin-email", window, cx).placeholder("you@example.com")
        });
        let code =
            cx.new(|cx| TextField::single_line("signin-code", window, cx).placeholder("000000"));
        let subs = vec![
            cx.subscribe_in(&email, window, Self::on_email),
            cx.subscribe_in(&code, window, Self::on_code),
        ];
        let restore = auth.clone();
        let task = spawn_io(cx, async move { restore.restore().await });
        cx.spawn_in(window, async move |this, cx| {
            let kept = task.await;
            let _ = this.update(cx, |s, cx| {
                s.screen = match kept {
                    Some(session) => {
                        cx.emit(SignedIn(session.clone()));
                        Screen::Done(session)
                    }
                    None => Screen::Email,
                };
                cx.notify();
            });
        })
        .detach();
        Self {
            auth,
            screen: Screen::Restoring,
            email,
            code,
            code_len: 0,
            last_tried: None,
            busy: false,
            error: None,
            last_send: None,
            sent_at: None,
            _ticker: None,
            _subs: subs,
        }
    }

    pub fn screen(&self) -> &Screen {
        &self.screen
    }

    fn on_email(
        &mut self,
        field: &Entity<TextField>,
        event: &TextFieldEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        match event {
            TextFieldEvent::Change(_) => {
                if self.error.take().is_some() {
                    cx.notify();
                }
            }
            TextFieldEvent::Commit(_) if field.read(cx).focus_handle(cx).is_focused(window) => {
                self.send(window, cx)
            }
            _ => {}
        }
    }

    fn on_code(
        &mut self,
        field: &Entity<TextField>,
        event: &TextFieldEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        match event {
            TextFieldEvent::Change(text) => {
                let digits: String = text.chars().filter(char::is_ascii_digit).take(6).collect();
                let before = self.code_len;
                self.code_len = digits.len();
                if digits != text.as_ref() {
                    field.update(cx, |f, cx| f.set_value(digits.clone(), window, cx));
                }
                self.error = None;
                cx.notify();
                // A pasted code verifies at once (it arrived whole, not digit by digit).
                let pasted = digits.len() >= before + 2 || (digits.len() == 6 && before == 6);
                if digits.len() == 6
                    && pasted
                    && self.last_tried.as_deref() != Some(digits.as_str())
                {
                    self.verify(window, cx);
                }
            }
            TextFieldEvent::Commit(_) if field.read(cx).focus_handle(cx).is_focused(window) => {
                self.verify(window, cx)
            }
            _ => {}
        }
    }

    fn resend_left(&self, cx: &Context<Self>) -> u64 {
        let now = cx.background_executor().now();
        self.last_send.as_ref().map_or(0, |(_, at)| {
            at.saturating_duration_since(now).as_secs_f64().ceil() as u64
        })
    }

    fn start_ticker(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self._ticker = Some(cx.spawn_in(window, async move |this, cx| loop {
            cx.background_executor().timer(Duration::from_secs(1)).await;
            let more = this.update(cx, |s, cx| {
                cx.notify();
                s.resend_left(cx) > 0
            });
            if !matches!(more, Ok(true)) {
                break;
            }
        }));
    }

    fn email_value(&self, cx: &Context<Self>) -> String {
        self.email.read(cx).value(cx).trim().to_lowercase()
    }

    fn send(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.busy {
            return;
        }
        let email = self.email_value(cx);
        if email.is_empty() {
            self.error = Some("Enter your email address.".into());
            cx.notify();
            return;
        }
        // The code sent moments ago still works: go back to it rather than asking again.
        if matches!(self.screen, Screen::Email)
            && self.resend_left(cx) > 0
            && self.last_send.as_ref().is_some_and(|(e, _)| *e == email)
        {
            self.error = None;
            self.screen = Screen::Code;
            cx.notify();
            return;
        }
        self.busy = true;
        self.error = None;
        cx.notify();
        let sending_at = unix_now();
        let auth = self.auth.clone();
        let to = email.clone();
        let task = spawn_io(cx, async move { auth.send_code(&to).await });
        cx.spawn_in(window, async move |this, cx| {
            let result = task.await;
            let _ = this.update_in(cx, |s, window, cx| {
                s.busy = false;
                let now = cx.background_executor().now();
                match result {
                    Ok(()) => {
                        s.sent_at = Some(sending_at);
                        s.last_send = Some((
                            email,
                            now + Duration::from_secs(u64::from(OTP_RESEND_SECONDS)),
                        ));
                        s.go_to_code(window, cx);
                    }
                    Err(e) if e.status.is_none() && e.message.is_empty() => {
                        s.error = Some(CANNOT_REACH_MESSAGE.into());
                    }
                    Err(e) => match describe_otp_send_error(&e) {
                        OtpSendFailure::Wait { seconds, .. } => {
                            if s.last_send.as_ref().is_none_or(|(prev, _)| *prev != email) {
                                s.sent_at = Some(
                                    unix_now()
                                        - i64::from(OTP_RESEND_SECONDS.saturating_sub(seconds)),
                                );
                            }
                            s.last_send =
                                Some((email, now + Duration::from_secs(u64::from(seconds))));
                            s.go_to_code(window, cx);
                        }
                        OtpSendFailure::Message(m) => s.error = Some(m.into()),
                    },
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn go_to_code(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.screen = Screen::Code;
        self.code_len = 0;
        self.code.update(cx, |f, cx| f.set_value("", window, cx));
        self.start_ticker(window, cx);
        let focus = self.code.read(cx).focus_handle(cx);
        window.defer(cx, move |window, cx| focus.focus(window, cx));
    }

    fn verify(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.busy {
            return;
        }
        let code: String = self
            .code
            .read(cx)
            .value(cx)
            .chars()
            .filter(char::is_ascii_digit)
            .collect();
        if code.len() != 6 {
            self.error = Some("Enter the 6-digit code from your email.".into());
            cx.notify();
            return;
        }
        self.busy = true;
        self.error = None;
        cx.notify();
        self.last_tried = Some(code.clone());
        let auth = self.auth.clone();
        let email = self.email_value(cx);
        let sent_at = self.sent_at;
        let task = spawn_io(cx, async move { auth.verify(&email, &code, sent_at).await });
        cx.spawn_in(window, async move |this, cx| {
            let result = task.await;
            let _ = this.update(cx, |s, cx| {
                s.busy = false;
                match result {
                    Ok(v) => {
                        cx.emit(SignedIn(v.session.clone()));
                        s.screen = Screen::Done(v.session)
                    }
                    Err(AuthError::Offline) => s.error = Some(CANNOT_REACH_MESSAGE.into()),
                    Err(AuthError::Refused(m)) if !m.is_empty() => s.error = Some(m.into()),
                    Err(_) => s.error = Some("Enter the 6-digit code from your email.".into()),
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn resend(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.resend_left(cx) > 0 {
            return;
        }
        self.code_len = 0;
        self.code.update(cx, |f, cx| f.set_value("", window, cx));
        self.error = None;
        let screen = std::mem::replace(&mut self.screen, Screen::Email);
        self.send(window, cx);
        if !matches!(self.screen, Screen::Code) {
            self.screen = screen;
        }
    }

    fn back(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.screen = Screen::Email;
        self.code_len = 0;
        self.code.update(cx, |f, cx| f.set_value("", window, cx));
        self.error = None;
        cx.notify();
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

impl Render for SignIn {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let muted = theme::color(cx, Token::MutedForeground);
        let page = div()
            .size_full()
            .flex()
            .items_center()
            .justify_center()
            .bg(theme::color(cx, Token::Background));
        match &self.screen {
            Screen::Restoring => {
                return page.child(
                    text::font(
                        labelled("signin-restoring", "Checking your session…".into())
                            .px(sp(5.))
                            .py(sp(3.))
                            .rounded(theme::px(cx, Token::RadiusLg))
                            .border_1()
                            .border_color(theme::color(cx, Token::Border))
                            .bg(theme::color(cx, Token::Card)),
                        Family::Sans,
                        Token::TextSm,
                        Token::FontWeightRegular,
                        cx,
                    )
                    .text_color(muted),
                );
            }
            Screen::Done(session) => {
                let who: SharedString = format!(
                    "Signed in as {}",
                    session.user.email.clone().unwrap_or_default()
                )
                .into();
                return page.child(
                    text::font(
                        labelled("signin-done", who),
                        Family::Sans,
                        Token::TextSm,
                        Token::FontWeightRegular,
                        cx,
                    )
                    .text_color(muted),
                );
            }
            _ => {}
        }
        let code_step = matches!(self.screen, Screen::Code);
        let title: SharedString = if code_step {
            "Check your email".into()
        } else {
            "Log in or create account".into()
        };
        let subtitle: SharedString = if code_step {
            format!("Enter the six-digit code we sent. It works for {OTP_VALID_MINUTES} minutes.")
                .into()
        } else {
            "We’ll email you a secure code to continue.".into()
        };
        let me = cx.entity();
        let heading = div()
            .relative()
            .w_full()
            .flex()
            .flex_col()
            .items_center()
            .mb(sp(7.))
            .child(
                div()
                    .mb(if code_step { sp(10.) } else { sp(6.) })
                    .child(ModuoMark::new(IconSize::Lg)),
            )
            .child(
                text::font(
                    labelled("signin-title", title).w_full().text_center(),
                    Family::Display,
                    Token::Text2xl,
                    Token::FontWeightSemibold,
                    cx,
                )
                .text_color(theme::color(cx, Token::Foreground)),
            )
            .child(
                text::font(
                    div()
                        .mt(sp(2.))
                        .max_w(sp(75.))
                        .text_center()
                        .child(subtitle),
                    Family::Sans,
                    Token::TextSm,
                    Token::FontWeightRegular,
                    cx,
                )
                .text_color(muted),
            )
            .when(code_step, |el| {
                let back = me.clone();
                el.child(
                    div().absolute().left_0().top(sp(16.)).child(
                        Button::icon("signin-back", IconName::ArrowLeft, "Back to email")
                            .disabled(self.busy)
                            .on_click(move |window, cx| {
                                back.update(cx, |s, cx| s.back(window, cx))
                            }),
                    ),
                )
            });
        let busy = self.busy;
        let email_blank = self.email_value(cx).is_empty();
        let body = if code_step {
            let verify = me.clone();
            let resend = me.clone();
            let left = self.resend_left(cx);
            let resend_label: SharedString = if left > 0 {
                format!("Resend in {}", format_countdown(left as f64)).into()
            } else {
                "Didn't receive it? Resend code".into()
            };
            div()
                .w_full()
                .flex()
                .flex_col()
                .gap(sp(4.))
                .child(self.code.clone())
                .child(
                    Button::new(
                        "signin-verify",
                        if busy { "Verifying…" } else { "Continue" },
                    )
                    .size(ButtonSize::Lg)
                    .loading(busy)
                    .disabled(self.code_len != 6 && !busy)
                    .on_click(move |window, cx| verify.update(cx, |s, cx| s.verify(window, cx))),
                )
                .child(
                    div().mt(sp(4.)).flex().justify_center().child(
                        Button::new("signin-resend", resend_label)
                            .variant(ButtonVariant::Link)
                            .size(ButtonSize::Sm)
                            .disabled(busy || left > 0)
                            .on_click(move |window, cx| {
                                resend.update(cx, |s, cx| s.resend(window, cx))
                            }),
                    ),
                )
        } else {
            let send = me.clone();
            div()
                .w_full()
                .flex()
                .flex_col()
                .gap(sp(5.))
                .child(self.email.clone())
                .child(
                    Button::new(
                        "signin-send",
                        if busy {
                            "Sending…"
                        } else {
                            "Continue with email"
                        },
                    )
                    .size(ButtonSize::Lg)
                    .loading(busy)
                    .disabled(!busy && email_blank)
                    .on_click(move |window, cx| send.update(cx, |s, cx| s.send(window, cx))),
                )
        };
        let error = self.error.clone().map(|m| {
            text::font(
                labelled("signin-error", m)
                    .mt(sp(4.))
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
        });
        page.child(
            div()
                .w_full()
                .max_w(sp(120.))
                .px(sp(5.))
                .flex()
                .flex_col()
                .child(heading)
                .child(body)
                .children(error),
        )
    }
}
