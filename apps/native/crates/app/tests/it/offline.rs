//! NF-26: offline with a stored session the app opens; offline without one, sign-in says it
//! cannot reach Moduo.

use crate::support;

use std::sync::Arc;

use moduo_app::signin::CANNOT_REACH_MESSAGE;
use moduo_auth::MemoryStore;
use support::*;

/// Nothing listens here.
const OFFLINE: &str = "http://127.0.0.1:9";

#[test]
fn a_stored_session_opens_the_app_offline() {
    let mut rt = mount(OFFLINE, store_with_session(), "offline-kept");
    until(&mut rt, "signed in", |rt| rt.state.user_id() == Some("u-1"));
    // No remembered workspaces and no network: the gate says so and offers Try again.
    until(&mut rt, "the network copy", |rt| {
        shown(rt, "workspace-error")
    });
    assert_eq!(
        label(&rt, "workspace-error").as_deref(),
        Some(CANNOT_REACH_MESSAGE)
    );
}

#[test]
fn sign_in_offline_shows_the_network_copy() {
    let mut rt = mount(OFFLINE, Arc::new(MemoryStore::default()), "offline-none");
    until(&mut rt, "the email screen", |rt| shown(rt, "signin-email"));
    type_in(&mut rt, "signin-email", "ola@example.com");
    click(&mut rt, "signin-send");
    until(&mut rt, "the network copy", |rt| shown(rt, "signin-error"));
    assert_eq!(
        label(&rt, "signin-error").as_deref(),
        Some(CANNOT_REACH_MESSAGE)
    );
}
