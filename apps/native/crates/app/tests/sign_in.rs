//! NF-26: email, code, wrong code, resend countdown; Enter submits each step; the send button is
//! busy once; a pasted code verifies.

mod support;

use std::time::Duration;

use moduo_auth::MemoryStore;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{self, prelude::*};
use support::*;

const SESSION: &str = r#"{"access_token":"at-1","refresh_token":"rt-1","expires_at":2000000000,"user":{"id":"u-1","email":"ola@example.com","email_confirmed_at":"2026-01-01T00:00:00Z"}}"#;

#[gpui::test]
async fn email_code_wrong_code_resend_countdown(cx: &mut gpui::TestAppContext) {
    let fake = fake(cx).await;
    fake.answer("/auth/v1/otp", 200, "{}");
    fake.answer(
        "/auth/v1/verify",
        403,
        r#"{"code":403,"error_code":"otp_expired","msg":"Token has expired or is invalid"}"#,
    );
    let h = mount(cx, &fake.url, std::sync::Arc::new(MemoryStore::default()));
    until(cx, h, "the email screen", |cx, h| {
        shown(cx, h, "signin-email")
    });
    assert_eq!(
        label(cx, h, "signin-title").as_deref(),
        Some("Log in or create account")
    );

    // A blank address: Enter sends nothing (the button is disabled, as on the web).
    act(cx, h, |w, cx| w.click("signin-email", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(
        fake.count("/auth/v1/otp"),
        0,
        "nothing is sent for a blank address"
    );

    type_in(cx, h, "signin-email", " Ola@Example.com ");
    act(cx, h, |w, cx| w.click("signin-send", cx));
    until(cx, h, "the code screen", |cx, h| {
        shown(cx, h, "signin-code")
    });
    assert!(
        fake.last("/auth/v1/otp")
            .unwrap()
            .body
            .contains("\"email\":\"ola@example.com\""),
        "trimmed and lower-cased"
    );
    assert_eq!(
        label(cx, h, "signin-title").as_deref(),
        Some("Check your email")
    );
    assert_eq!(
        label(cx, h, "signin-resend").as_deref(),
        Some("Resend in 1:00")
    );

    type_in(cx, h, "signin-code", "123456");
    until(cx, h, "the refusal", |cx, h| shown(cx, h, "signin-error"));
    assert_eq!(
        label(cx, h, "signin-error").as_deref(),
        Some("Token has expired or is invalid"),
        "the server's words"
    );

    // A new code pasted over the wrong one verifies too.
    type_in(cx, h, "signin-code", "654321");
    until(cx, h, "the second check", |_, _| {
        fake.count("/auth/v1/verify") == 2
    });

    cx.executor().advance_clock(Duration::from_secs(61));
    cx.run_until_parked();
    assert_eq!(
        label(cx, h, "signin-resend").as_deref(),
        Some("Didn't receive it? Resend code")
    );
    act(cx, h, |w, cx| w.click("signin-resend", cx));
    until(cx, h, "the second code", |_, _| {
        fake.count("/auth/v1/otp") == 2
    });
    until(cx, h, "a new countdown", |cx, h| {
        label(cx, h, "signin-resend").as_deref() == Some("Resend in 1:00")
    });

    act(cx, h, |w, cx| w.click("signin-back", cx));
    assert!(shown(cx, h, "signin-email"), "back to the email screen");
}

#[gpui::test]
async fn enter_submits_each_step(cx: &mut gpui::TestAppContext) {
    let fake = fake(cx).await;
    fake.answer("/auth/v1/otp", 200, "{}");
    fake.answer("/auth/v1/verify", 200, SESSION);
    let h = mount(cx, &fake.url, std::sync::Arc::new(MemoryStore::default()));
    until(cx, h, "the email screen", |cx, h| {
        shown(cx, h, "signin-email")
    });
    type_in(cx, h, "signin-email", "ola@example.com");
    act(cx, h, |w, cx| w.press("enter", cx));
    until(cx, h, "the code screen", |cx, h| {
        shown(cx, h, "signin-code")
    });
    act(cx, h, |w, cx| w.click("signin-code", cx));
    for d in ["1", "2", "3", "4", "5", "6"] {
        act(cx, h, move |w, cx| w.input(d, cx));
    }
    act(cx, h, |w, cx| w.press("enter", cx));
    until(cx, h, "signed in", |cx, h| shown(cx, h, "signin-done"));
    assert_eq!(fake.count("/auth/v1/verify"), 1);
}

#[gpui::test]
async fn the_send_button_is_busy_once(cx: &mut gpui::TestAppContext) {
    let fake = fake(cx).await;
    fake.answer("/auth/v1/otp", 200, "{}");
    let h = mount(cx, &fake.url, std::sync::Arc::new(MemoryStore::default()));
    until(cx, h, "the email screen", |cx, h| {
        shown(cx, h, "signin-email")
    });
    type_in(cx, h, "signin-email", "ola@example.com");
    cx.update_window(h, |_, w, cx| {
        w.click("signin-send", cx);
        w.click("signin-send", cx);
    })
    .unwrap();
    assert_eq!(
        label(cx, h, "signin-send").as_deref(),
        Some("Sending…"),
        "busy while it sends"
    );
    until(cx, h, "the code screen", |cx, h| {
        shown(cx, h, "signin-code")
    });
    assert_eq!(fake.count("/auth/v1/otp"), 1, "two presses, one request");
}

#[gpui::test]
async fn a_pasted_code_fills_the_field_and_verifies(cx: &mut gpui::TestAppContext) {
    let fake = fake(cx).await;
    fake.answer("/auth/v1/otp", 200, "{}");
    fake.answer("/auth/v1/verify", 200, SESSION);
    let h = mount(cx, &fake.url, std::sync::Arc::new(MemoryStore::default()));
    until(cx, h, "the email screen", |cx, h| {
        shown(cx, h, "signin-email")
    });
    type_in(cx, h, "signin-email", "ola@example.com");
    act(cx, h, |w, cx| w.press("enter", cx));
    until(cx, h, "the code screen", |cx, h| {
        shown(cx, h, "signin-code")
    });
    type_in(cx, h, "signin-code", "123 - 456");
    until(cx, h, "signed in", |cx, h| shown(cx, h, "signin-done"));
    assert!(
        fake.last("/auth/v1/verify")
            .unwrap()
            .body
            .contains("\"token\":\"123456\""),
        "spaces and the dash dropped"
    );
}
