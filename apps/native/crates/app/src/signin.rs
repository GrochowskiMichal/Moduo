//! Sign-in (`auth-page.tsx`, `email-auth-panel.tsx`): "Checking your session…", then the email
//! screen or the app. The emailed six-digit code signs in, with the web app's words, its resend
//! countdown and its errors. Offline with a kept session the app opens; offline without one,
//! sign-in says it cannot reach Moduo. Every string here is copied from the React panel, except
//! the network line, which the web leaves to the browser.
//!
//! The state is a plain struct the window holds; its async work (restore, send, verify) runs on
//! tokio through [`Io`] and comes back through its inbox, drained by [`SignIn::poll`]. The
//! countdown reads the window's frame clock, so a test moves it by advancing frames.

use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use moduo_auth::copy::{
    describe_otp_send_error, format_countdown, OtpSendFailure, OTP_RESEND_SECONDS,
    OTP_VALID_MINUTES,
};
use moduo_auth::{Auth, AuthError, OtpSendError, Session, Verified};
use moduo_ui::primitives::{
    Button, ButtonSize, ButtonVariant, IconButton, TextField, TextFieldState,
};
use moduo_ui::rune::{self, El, Tx};
use moduo_ui::text::{self, Family};
use moduo_ui::{sp, theme, IconName, IconSize, Token};

use crate::runtime::{Inbox, Io};

/// What sign-in says when the request never reached Moduo.
pub const CANNOT_REACH_MESSAGE: &str = "Can't reach Moduo. Check your connection and try again.";
const ENTER_EMAIL: &str = "Enter your email address.";
const ENTER_CODE: &str = "Enter the 6-digit code from your email.";

/// Where sign-in is.
#[derive(Clone, Debug)]
pub enum Screen {
    Restoring,
    Email,
    Code,
    /// Signed in: the workspace step decides what comes next (NF-27).
    Done(Session),
}

/// What tokio hands back.
pub enum SignInMsg {
    Restored(Option<Session>),
    Sent {
        email: String,
        sending_at: i64,
        result: Result<(), OtpSendError>,
    },
    Verified(Result<Verified, AuthError>),
}

pub struct SignIn {
    auth: Option<Arc<Auth>>,
    inbox: Inbox<SignInMsg>,
    pub screen: Screen,
    pub email: TextFieldState,
    pub code: TextFieldState,
    code_len: usize,
    /// The code sent last for checking: a different six digits arriving whole verifies.
    last_tried: Option<String>,
    pub busy: bool,
    pub error: Option<String>,
    /// The address the last code went to and when (frame clock) another may be asked for.
    last_send: Option<(String, f64)>,
    sent_at: Option<i64>,
    /// The frame clock, from the window's `poll`.
    now: f64,
    /// Signed in: taken by the window, which opens the workspace step.
    pub signed_in: Option<Session>,
}

fn unix_now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() as i64)
}

impl SignIn {
    /// Sign-in against `auth`: it first restores a kept session ("Checking your session…").
    pub fn new(auth: Arc<Auth>, io: &Io) -> Self {
        let mut s = Self::idle(Screen::Restoring);
        let restore = auth.clone();
        io.send_to(
            &s.inbox,
            async move { restore.restore().await },
            SignInMsg::Restored,
        );
        s.auth = Some(auth);
        s
    }

    /// A screen with no backend behind it (snapshots, a bare window).
    pub fn idle(screen: Screen) -> Self {
        Self {
            auth: None,
            inbox: Inbox::default(),
            screen,
            email: TextFieldState::new(""),
            code: TextFieldState::new(""),
            code_len: 0,
            last_tried: None,
            busy: false,
            error: None,
            last_send: None,
            sent_at: None,
            now: 0.0,
            signed_in: None,
        }
    }

    /// Drains what tokio sent; true when something changed. Asks for a wake each second while
    /// the resend countdown runs.
    pub fn poll(&mut self, now: f64, io: &Io, tx: &mut Tx) -> bool {
        let ticked = self.resend_left() != self.resend_left_at(now);
        self.now = now;
        let mut changed = ticked;
        for msg in self.inbox.drain() {
            changed = true;
            self.take(msg, io);
        }
        if matches!(self.screen, Screen::Code) && self.resend_left() > 0 {
            let until = self.last_send.as_ref().map_or(0.0, |(_, at)| *at);
            let next = (until - now).fract();
            let next = if next <= 0.0 { 1.0 } else { next };
            tx.wake_after(std::time::Duration::from_secs_f64(next));
        }
        changed
    }

    fn take(&mut self, msg: SignInMsg, _io: &Io) {
        match msg {
            SignInMsg::Restored(kept) => {
                self.screen = match kept {
                    Some(session) => self.done(session),
                    None => Screen::Email,
                };
            }
            SignInMsg::Sent {
                email,
                sending_at,
                result,
            } => {
                self.busy = false;
                match result {
                    Ok(()) => {
                        self.sent_at = Some(sending_at);
                        self.last_send = Some((email, self.now + f64::from(OTP_RESEND_SECONDS)));
                        self.go_to_code();
                    }
                    Err(e) if e.status.is_none() && e.message.is_empty() => {
                        self.error = Some(CANNOT_REACH_MESSAGE.into());
                    }
                    Err(e) => match describe_otp_send_error(&e) {
                        OtpSendFailure::Wait { seconds, .. } => {
                            if self
                                .last_send
                                .as_ref()
                                .is_none_or(|(prev, _)| *prev != email)
                            {
                                self.sent_at = Some(
                                    unix_now()
                                        - i64::from(OTP_RESEND_SECONDS.saturating_sub(seconds)),
                                );
                            }
                            self.last_send = Some((email, self.now + f64::from(seconds)));
                            self.go_to_code();
                        }
                        OtpSendFailure::Message(m) => self.error = Some(m),
                    },
                }
            }
            SignInMsg::Verified(result) => {
                self.busy = false;
                match result {
                    Ok(v) => self.screen = self.done(v.session),
                    Err(AuthError::Offline) => self.error = Some(CANNOT_REACH_MESSAGE.into()),
                    Err(AuthError::Refused(m)) if !m.is_empty() => self.error = Some(m),
                    Err(_) => self.error = Some(ENTER_CODE.into()),
                }
            }
        }
    }

    fn done(&mut self, session: Session) -> Screen {
        self.signed_in = Some(session.clone());
        Screen::Done(session)
    }

    /// Whole seconds until another code may be asked for.
    pub fn resend_left(&self) -> u64 {
        self.resend_left_at(self.now)
    }

    fn resend_left_at(&self, now: f64) -> u64 {
        self.last_send
            .as_ref()
            .map_or(0, |(_, at)| (at - now).max(0.0).ceil() as u64)
    }

    fn email_value(&self) -> String {
        self.email.value().trim().to_lowercase()
    }

    /// The email field changed: an old error goes.
    pub fn email_changed(&mut self) {
        self.error = None;
    }

    /// The code field changed: only digits stay (six at most); a code that arrived whole (a
    /// paste) verifies at once.
    pub fn code_changed(&mut self, io: &Io, text: &str) {
        let digits: String = text.chars().filter(char::is_ascii_digit).take(6).collect();
        let before = self.code_len;
        self.code_len = digits.len();
        if digits != text {
            self.code.set_value(digits.clone());
        }
        self.error = None;
        let pasted = digits.len() >= before + 2 || (digits.len() == 6 && before == 6);
        if digits.len() == 6 && pasted && self.last_tried.as_deref() != Some(digits.as_str()) {
            self.verify(io);
        }
    }

    /// Continue with email: sends a code (once, however often it is pressed).
    pub fn send(&mut self, io: &Io) {
        if self.busy {
            return;
        }
        let email = self.email_value();
        if email.is_empty() {
            self.error = Some(ENTER_EMAIL.into());
            return;
        }
        // The code sent moments ago still works: go back to it rather than asking again.
        if matches!(self.screen, Screen::Email)
            && self.resend_left() > 0
            && self.last_send.as_ref().is_some_and(|(e, _)| *e == email)
        {
            self.error = None;
            self.screen = Screen::Code;
            self.code.focus();
            return;
        }
        let Some(auth) = self.auth.clone() else {
            return;
        };
        self.busy = true;
        self.error = None;
        let sending_at = unix_now();
        let to = email.clone();
        io.send_to(
            &self.inbox,
            async move { auth.send_code(&to).await },
            move |result| SignInMsg::Sent {
                email,
                sending_at,
                result,
            },
        );
    }

    fn go_to_code(&mut self) {
        self.screen = Screen::Code;
        self.code_len = 0;
        self.code.set_value("");
        self.code.focus();
    }

    /// Continue on the code screen.
    pub fn verify(&mut self, io: &Io) {
        if self.busy {
            return;
        }
        let code: String = self
            .code
            .value()
            .chars()
            .filter(char::is_ascii_digit)
            .collect();
        if code.len() != 6 {
            self.error = Some(ENTER_CODE.into());
            return;
        }
        let Some(auth) = self.auth.clone() else {
            return;
        };
        self.busy = true;
        self.error = None;
        self.last_tried = Some(code.clone());
        let email = self.email_value();
        let sent_at = self.sent_at;
        io.send_to(
            &self.inbox,
            async move { auth.verify(&email, &code, sent_at).await },
            SignInMsg::Verified,
        );
    }

    /// "Didn't receive it? Resend code", once the countdown has run out.
    pub fn resend(&mut self, io: &Io) {
        if self.resend_left() > 0 {
            return;
        }
        self.code_len = 0;
        self.code.set_value("");
        self.error = None;
        let screen = std::mem::replace(&mut self.screen, Screen::Email);
        self.send(io);
        // Sending keeps the code screen up while the request runs.
        if !matches!(self.screen, Screen::Code) {
            self.screen = screen;
        }
    }

    /// Back to email.
    pub fn back(&mut self) {
        self.screen = Screen::Email;
        self.code_len = 0;
        self.code.set_value("");
        self.error = None;
        self.email.focus();
    }
}

/// What the sign-in view needs from the window state.
pub trait SignInHost: 'static {
    fn signin(&mut self) -> &mut SignIn;
    fn io(&self) -> Io;
}

fn with<S: SignInHost>(f: impl Fn(&mut SignIn, &Io) + 'static) -> impl Fn(&mut S) + 'static {
    move |s: &mut S| {
        let io = s.io();
        f(s.signin(), &io)
    }
}

/// A line of text with a key and its words as its accessible label (tests read it).
pub fn labelled(key: &str, words: impl Into<String>, size: Token, color: Token) -> El {
    let words = words.into();
    text::styled(
        words.clone(),
        text::font(Family::Sans, size, Token::FontWeightRegular),
        color,
    )
    .key(key)
    .label(words)
}

/// The page every pre-app screen centres on.
pub fn page(child: El) -> El {
    rune::col()
        .w_full()
        .h_full()
        .center()
        .fill(theme::c(Token::Background))
        .child(child)
}

/// The red box under a form.
pub fn error_box(key: &str, message: &str) -> El {
    rune::el()
        .w_full()
        .px(sp(4.0))
        .py(sp(3.0))
        .radius(theme::px(Token::RadiusMd))
        .border(1.0, theme::c_alpha(Token::Destructive, 30.0))
        .fill(theme::c_alpha(Token::Destructive, 10.0))
        .child(labelled(key, message, Token::TextSm, Token::Destructive).wrap())
}

/// The sign-in screen for its state.
pub fn view<S: SignInHost>(s: &SignIn) -> El {
    match &s.screen {
        Screen::Restoring => {
            return page(
                rune::el()
                    .px(sp(5.0))
                    .py(sp(3.0))
                    .radius(theme::px(Token::RadiusLg))
                    .border(1.0, theme::c(Token::Border))
                    .fill(theme::c(Token::Card))
                    .child(labelled(
                        "signin-restoring",
                        "Checking your session…",
                        Token::TextSm,
                        Token::MutedForeground,
                    )),
            );
        }
        Screen::Done(session) => {
            let who = format!(
                "Signed in as {}",
                session.user.email.clone().unwrap_or_default()
            );
            return page(labelled(
                "signin-done",
                who,
                Token::TextSm,
                Token::MutedForeground,
            ));
        }
        _ => {}
    }
    let code_step = matches!(s.screen, Screen::Code);
    let title = if code_step {
        "Check your email"
    } else {
        "Log in or create account"
    };
    let subtitle = if code_step {
        format!("Enter the six-digit code we sent. It works for {OTP_VALID_MINUTES} minutes.")
    } else {
        "We’ll email you a secure code to continue.".into()
    };
    let heading = rune::col()
        .w_full()
        .items_center()
        .mb(sp(7.0))
        .child(
            rune::el()
                .mb(if code_step { sp(10.0) } else { sp(6.0) })
                .child(moduo_ui::mark::ModuoMark::new(IconSize::Lg).build()),
        )
        .child(
            text::styled(
                title,
                text::font(Family::Display, Token::Text2xl, Token::FontWeightSemibold),
                Token::Foreground,
            )
            .key("signin-title")
            .label(title),
        )
        .child(
            rune::el().mt(sp(2.0)).max_w(sp(75.0)).child(
                text::styled(
                    subtitle,
                    text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
                    Token::MutedForeground,
                )
                .wrap()
                .w_full()
                .align(rune::Align::Center),
            ),
        );
    let body = if code_step {
        code_body::<S>(s)
    } else {
        email_body::<S>(s)
    };
    let mut column = rune::col()
        .w_full()
        .max_w(sp(120.0))
        .px(sp(5.0))
        .child(heading)
        .child(body);
    if let Some(m) = &s.error {
        column = column.child(
            rune::el()
                .w_full()
                .mt(sp(4.0))
                .child(error_box("signin-error", m)),
        );
    }
    let mut screen = rune::el().w_full().h_full().child(page(column));
    if code_step {
        // Back to email, above the form's top-left.
        screen = screen.child(
            rune::el()
                .pin(Some(sp(4.0)), Some(sp(4.0)), None, None)
                .child(
                    IconButton::new(IconName::ArrowLeft, "Back to email")
                        .key("signin-back")
                        .disabled(s.busy)
                        .on_press(with::<S>(|s, _| s.back()))
                        .build(),
                ),
        );
    }
    screen
}

fn email_body<S: SignInHost>(s: &SignIn) -> El {
    let busy = s.busy;
    let blank = s.email_value().is_empty();
    rune::col()
        .w_full()
        .gap(sp(5.0))
        .child(
            TextField::new("signin-email", &s.email, |s: &mut S| &mut s.signin().email)
                .placeholder("you@example.com")
                .on_change(|s: &mut S, _| s.signin().email_changed())
                .on_submit(|s: &mut S, _| with::<S>(|s, io| s.send(io))(s))
                .build(),
        )
        .child(
            Button::new(if busy {
                "Sending…"
            } else {
                "Continue with email"
            })
            .key("signin-send")
            .size(ButtonSize::Lg)
            .loading(busy)
            .disabled(!busy && blank)
            .on_press(with::<S>(|s, io| s.send(io)))
            .build()
            .w_full(),
        )
}

fn code_body<S: SignInHost>(s: &SignIn) -> El {
    let busy = s.busy;
    let left = s.resend_left();
    let resend_label = if left > 0 {
        format!("Resend in {}", format_countdown(left as f64))
    } else {
        "Didn't receive it? Resend code".into()
    };
    rune::col()
        .w_full()
        .gap(sp(4.0))
        .child(
            TextField::new("signin-code", &s.code, |s: &mut S| &mut s.signin().code)
                .placeholder("000000")
                .on_change(|s: &mut S, t| {
                    let io = s.io();
                    s.signin().code_changed(&io, t)
                })
                .on_submit(|s: &mut S, _| with::<S>(|s, io| s.verify(io))(s))
                .build(),
        )
        .child(
            Button::new(if busy { "Verifying…" } else { "Continue" })
                .key("signin-verify")
                .size(ButtonSize::Lg)
                .loading(busy)
                .disabled(s.code_len != 6 && !busy)
                .on_press(with::<S>(|s, io| s.verify(io)))
                .build()
                .w_full(),
        )
        .child(
            rune::row().w_full().mt(sp(4.0)).justify_center().child(
                Button::new(resend_label)
                    .key("signin-resend")
                    .variant(ButtonVariant::Link)
                    .size(ButtonSize::Sm)
                    .disabled(busy || left > 0)
                    .on_press(with::<S>(|s, io| s.resend(io)))
                    .build(),
            ),
        )
}
