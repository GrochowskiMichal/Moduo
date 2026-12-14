//! NF-26: email, code, wrong code, resend countdown; Enter submits each step; the send button is
//! busy once; a pasted code verifies.

use crate::support;

use std::sync::Arc;

use moduo_auth::MemoryStore;
use moduo_ui::rune::{Key, Mods};
use support::*;

#[test]
fn email_code_wrong_code_resend_countdown() {
    let (_io, fake) = fake();
    fake.answer("/auth/v1/otp", 200, "{}");
    fake.answer(
        "/auth/v1/verify",
        403,
        r#"{"code":403,"error_code":"otp_expired","msg":"Token has expired or is invalid"}"#,
    );
    let mut rt = mount(&fake.url, Arc::new(MemoryStore::default()), "signin-flow");
    until(&mut rt, "the email screen", |rt| shown(rt, "signin-email"));
    assert_eq!(
        label(&rt, "signin-title").as_deref(),
        Some("Log in or create account")
    );

    // A blank address: Enter sends nothing.
    click(&mut rt, "signin-email");
    enter(&mut rt);
    assert_eq!(
        fake.count("/auth/v1/otp"),
        0,
        "nothing is sent for a blank address"
    );

    type_in(&mut rt, "signin-email", " Ola@Example.com ");
    click(&mut rt, "signin-send");
    until(&mut rt, "the code screen", |rt| shown(rt, "signin-code"));
    assert!(
        fake.last("/auth/v1/otp")
            .unwrap()
            .body
            .contains("\"email\":\"ola@example.com\""),
        "trimmed and lower-cased"
    );
    assert_eq!(
        label(&rt, "signin-title").as_deref(),
        Some("Check your email")
    );
    assert_eq!(
        label(&rt, "signin-resend").as_deref(),
        Some("Resend in 1:00")
    );

    type_in(&mut rt, "signin-code", "123456");
    until(&mut rt, "the refusal", |rt| shown(rt, "signin-error"));
    assert_eq!(
        label(&rt, "signin-error").as_deref(),
        Some("Token has expired or is invalid"),
        "the server's words"
    );

    // A new code pasted over the wrong one verifies too.
    type_in(&mut rt, "signin-code", "654321");
    until(&mut rt, "the second check", |_| {
        fake.count("/auth/v1/verify") == 2
    });

    rt.frame(61.0);
    step(&mut rt);
    assert_eq!(
        label(&rt, "signin-resend").as_deref(),
        Some("Didn't receive it? Resend code")
    );
    click(&mut rt, "signin-resend");
    until(&mut rt, "the second code", |_| {
        fake.count("/auth/v1/otp") == 2
    });
    until(&mut rt, "a new countdown", |rt| {
        label(rt, "signin-resend").as_deref() == Some("Resend in 1:00")
    });

    click(&mut rt, "signin-back");
    assert!(shown(&rt, "signin-email"), "back to the email screen");
}

#[test]
fn enter_submits_each_step() {
    let (_io, fake) = fake();
    fake.answer("/auth/v1/otp", 200, "{}");
    fake.answer("/auth/v1/verify", 200, SESSION);
    let mut rt = mount(&fake.url, Arc::new(MemoryStore::default()), "signin-enter");
    until(&mut rt, "the email screen", |rt| shown(rt, "signin-email"));
    type_in(&mut rt, "signin-email", "ola@example.com");
    enter(&mut rt);
    until(&mut rt, "the code screen", |rt| shown(rt, "signin-code"));
    click(&mut rt, "signin-code");
    for d in ["1", "2", "3", "4", "5", "6"] {
        press(&mut rt, Key::Text(d.into()), Mods::default());
    }
    assert_eq!(
        fake.count("/auth/v1/verify"),
        0,
        "typed digit by digit: no auto-verify"
    );
    enter(&mut rt);
    until(&mut rt, "signed in", |rt| rt.state.user_id() == Some("u-1"));
    assert_eq!(fake.count("/auth/v1/verify"), 1);
}

/// A server that takes requests and never answers, counting them.
fn silent_server() -> (String, Arc<std::sync::atomic::AtomicUsize>) {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let seen = Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let count = seen.clone();
    std::thread::spawn(move || {
        let mut held = Vec::new();
        for stream in listener.incoming().flatten() {
            count.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            held.push(stream);
        }
    });
    (url, seen)
}

#[test]
fn the_send_button_is_busy_once() {
    let (url, seen) = silent_server();
    let mut rt = mount(&url, Arc::new(MemoryStore::default()), "signin-busy");
    until(&mut rt, "the email screen", |rt| shown(rt, "signin-email"));
    type_in(&mut rt, "signin-email", "ola@example.com");
    rt.click("signin-send");
    rt.click("signin-send");
    step(&mut rt);
    assert_eq!(
        label(&rt, "signin-send").as_deref(),
        Some("Sending…"),
        "busy while it sends"
    );
    for _ in 0..40 {
        step(&mut rt);
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
    assert_eq!(
        seen.load(std::sync::atomic::Ordering::SeqCst),
        1,
        "two presses, one request"
    );
}

#[test]
fn a_pasted_code_fills_the_field_and_verifies() {
    let (_io, fake) = fake();
    fake.answer("/auth/v1/otp", 200, "{}");
    fake.answer("/auth/v1/verify", 200, SESSION);
    let mut rt = mount(&fake.url, Arc::new(MemoryStore::default()), "signin-paste");
    until(&mut rt, "the email screen", |rt| shown(rt, "signin-email"));
    type_in(&mut rt, "signin-email", "ola@example.com");
    enter(&mut rt);
    until(&mut rt, "the code screen", |rt| shown(rt, "signin-code"));
    type_in(&mut rt, "signin-code", "123 - 456");
    until(&mut rt, "signed in", |rt| rt.state.user_id() == Some("u-1"));
    assert!(
        fake.last("/auth/v1/verify")
            .unwrap()
            .body
            .contains("\"token\":\"123456\""),
        "spaces and the dash dropped"
    );
}
