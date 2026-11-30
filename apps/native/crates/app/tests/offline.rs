//! NF-26: offline with a stored session the app opens to the shell; offline without one, sign-in
//! says it cannot reach Moduo.

mod support;

use std::sync::Arc;

use moduo_app::signin::CANNOT_REACH_MESSAGE;
use moduo_auth::MemoryStore;
use moduo_ui::gpui;
use moduo_ui::gpui::test::TestWindowExt as _;
use support::*;

/// Nothing listens here.
const OFFLINE: &str = "http://127.0.0.1:9";

#[gpui::test]
fn a_stored_session_opens_the_shell_offline(cx: &mut gpui::TestAppContext) {
    let h = mount(cx, OFFLINE, store_with_session());
    until(cx, h, "the shell", |cx, h| shown(cx, h, "signin-done"));
}

#[gpui::test]
fn sign_in_offline_shows_the_network_copy(cx: &mut gpui::TestAppContext) {
    let h = mount(cx, OFFLINE, Arc::new(MemoryStore::default()));
    until(cx, h, "the email screen", |cx, h| {
        shown(cx, h, "signin-email")
    });
    type_in(cx, h, "signin-email", "ola@example.com");
    act(cx, h, |w, cx| w.click("signin-send", cx));
    until(cx, h, "the network copy", |cx, h| {
        shown(cx, h, "signin-error")
    });
    assert_eq!(
        label(cx, h, "signin-error").as_deref(),
        Some(CANNOT_REACH_MESSAGE)
    );
}
