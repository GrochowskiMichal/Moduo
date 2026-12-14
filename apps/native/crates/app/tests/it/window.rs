//! The window: its size, minimum and title; a stored session opens on the Tasks frame; a person
//! with no workspace names one; a forced sign-out goes back to sign-in.

use crate::support;

use std::sync::Arc;

use moduo_app::window::{title, DEFAULT_SIZE, MIN_SIZE, TITLE};
use moduo_auth::MemoryStore;
use moduo_config::backend::Backend;
use support::*;

const WORKSPACES: &str =
    r#"[{"id":"w1","name":"Alpha","owner_id":"u-1","deleted_at":null,"workspace_members":[]}]"#;
const PROFILE: &str = r#"{"id":"u-1","plan_tier":"free"}"#;

#[test]
fn opens_at_the_default_size_with_the_minimum_and_title() {
    assert_eq!(DEFAULT_SIZE, (1280.0, 840.0));
    assert_eq!(MIN_SIZE, (1024.0, 700.0));
    assert_eq!(TITLE, "Moduo");
    assert_eq!(title(None), "Moduo");
    let local = Backend {
        url: "http://127.0.0.1:54321".into(),
        publishable_key: "k".into(),
    };
    assert_eq!(title(Some(&local)), "Moduo", "local: no suffix");
}

#[test]
fn a_stored_session_lands_on_the_tasks_frame() {
    let (_io, fake) = fake();
    fake.answer("/rest/v1/workspaces", 200, WORKSPACES);
    fake.answer("/rest/v1/profiles", 200, PROFILE);
    let mut rt = mount(&fake.url, store_with_session(), "window-restore");
    until(&mut rt, "the Tasks frame", |rt| shown(rt, "tasks-center"));
    assert_eq!(label(&rt, "module-tab-tasks").as_deref(), Some("Tasks"));
    assert_eq!(label(&rt, "workspace-switcher").as_deref(), Some("Alpha"));
}

#[test]
fn signing_in_lands_on_the_tasks_frame() {
    let (_io, fake) = fake();
    fake.answer("/auth/v1/otp", 200, "{}");
    fake.answer("/auth/v1/verify", 200, SESSION);
    fake.answer("/rest/v1/workspaces", 200, WORKSPACES);
    fake.answer("/rest/v1/profiles", 200, PROFILE);
    let mut rt = mount(&fake.url, Arc::new(MemoryStore::default()), "window-signin");
    until(&mut rt, "the email screen", |rt| shown(rt, "signin-email"));
    type_in(&mut rt, "signin-email", "ola@example.com");
    enter(&mut rt);
    until(&mut rt, "the code screen", |rt| shown(rt, "signin-code"));
    type_in(&mut rt, "signin-code", "123456");
    until(&mut rt, "the Tasks frame", |rt| shown(rt, "tasks-center"));
}

#[test]
fn no_workspace_names_the_first() {
    let (_io, fake) = fake();
    fake.answer("/rest/v1/workspaces", 200, "[]");
    fake.answer("/rest/v1/profiles", 200, PROFILE);
    let mut rt = mount(&fake.url, store_with_session(), "window-onboarding");
    until(&mut rt, "onboarding", |rt| shown(rt, "onboarding-title"));
    assert_eq!(
        label(&rt, "onboarding-title").as_deref(),
        Some("Set up your workspace")
    );
    // The list fills once the insert has run.
    fake.answer("/rest/v1/workspaces", 200, "[]");
    fake.answer("/rest/v1/workspaces", 201, "[]");
    fake.answer("/rest/v1/workspaces", 200, WORKSPACES);
    click(&mut rt, "onboarding-continue");
    until(&mut rt, "the Tasks frame", |rt| shown(rt, "tasks-center"));
    let insert = fake
        .all()
        .into_iter()
        .find(|s| s.method == "POST" && s.path == "/rest/v1/workspaces")
        .expect("an insert");
    assert!(
        insert.body.contains("\"name\":\"My workspace\""),
        "{}",
        insert.body
    );
}

#[test]
fn a_failed_load_offers_try_again() {
    let (_io, fake) = fake();
    fake.answer("/rest/v1/workspaces", 500, r#"{"message":"boom"}"#);
    fake.answer("/rest/v1/profiles", 200, PROFILE);
    let mut rt = mount(&fake.url, store_with_session(), "window-failed");
    until(&mut rt, "the error", |rt| shown(rt, "workspace-retry"));
    fake.answer("/rest/v1/workspaces", 200, WORKSPACES);
    click(&mut rt, "workspace-retry");
    until(&mut rt, "the Tasks frame", |rt| shown(rt, "tasks-center"));
}

#[test]
fn a_deleted_account_goes_back_to_sign_in() {
    let (_io, fake) = fake();
    fake.answer("/rest/v1/workspaces", 200, WORKSPACES);
    fake.answer(
        "/rest/v1/profiles",
        406,
        r#"{"code":"PGRST116","details":"The result contains 0 rows","message":"JSON object requested, multiple (or no) rows returned"}"#,
    );
    let mut rt = mount(&fake.url, store_with_session(), "window-gone");
    until(&mut rt, "sign-in", |rt| shown(rt, "signin-email"));
    assert!(rt.state.signed.is_none());
    assert!(
        rt.state.conn().unwrap().auth.session().is_none(),
        "the session ended"
    );
}

#[test]
fn a_forced_sign_out_goes_back_to_sign_in() {
    let (_io, fake) = fake();
    fake.answer("/rest/v1/workspaces", 200, WORKSPACES);
    fake.answer("/rest/v1/profiles", 200, PROFILE);
    let mut rt = mount(&fake.url, store_with_session(), "window-forced");
    until(&mut rt, "the Tasks frame", |rt| shown(rt, "tasks-center"));
    // The server refuses the refresh token: the auth crate ends the session and says so.
    fake.answer(
        "/auth/v1/token",
        400,
        r#"{"error_code":"refresh_token_not_found","msg":"Invalid Refresh Token"}"#,
    );
    let auth = rt.state.conn().unwrap().auth.clone();
    let refused = rt
        .state
        .io
        .block_on(async move { auth.after_unauthorized("at-1").await });
    assert!(refused.is_err());
    until(&mut rt, "sign-in", |rt| shown(rt, "signin-email"));
}
