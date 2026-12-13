//! NF-31 (AC15): below the server's minimum build the app shows "Update Moduo", stays readable
//! and refuses saves with the web app's message. The strip cannot be dismissed.

use crate::support;

use moduo_supabase::{Error, READ_ONLY_MESSAGE};
use support::*;

const WORKSPACES: &str =
    r#"[{"id":"w1","name":"Alpha","owner_id":"u-1","deleted_at":null,"workspace_members":[]}]"#;

#[test]
fn the_strip_shows_below_the_minimum_and_cannot_be_dismissed() {
    let (_io, fake) = fake();
    let minimum = moduo_supabase::testing::a_minimum_above_this_build();
    fake.answer(
        "/rest/v1/app_settings",
        200,
        &serde_json::json!({ "value": minimum }).to_string(),
    );
    fake.answer("/rest/v1/workspaces", 200, WORKSPACES);
    fake.answer(
        "/rest/v1/profiles",
        200,
        r#"{"id":"u-1","plan_tier":"free"}"#,
    );
    let mut rt = mount(&fake.url, store_with_session(), "min-build");
    until(&mut rt, "the strip over the app", |rt| {
        shown(rt, "update-strip") && shown(rt, "top-bar")
    });
    let line = label(&rt, "update-strip").unwrap();
    assert!(line.starts_with("Update Moduo."), "{line}");
    assert!(
        line.contains(&format!("({minimum} or newer can)")),
        "{line}"
    );
    assert!(
        !shown(&rt, "update-strip-dismiss"),
        "it cannot be dismissed"
    );
    let chrome = rt.state.chrome_ref().unwrap();
    assert!(
        !chrome.can_edit_tasks(),
        "nobody edits Tasks in a read-only build"
    );

    // A save is refused with the web app's message.
    let client = rt.state.conn().unwrap().client.clone();
    let err = rt
        .state
        .io
        .block_on(async move {
            client
                .from("tasks")
                .insert(serde_json::json!({"title": "x"}))
                .await
        })
        .unwrap_err();
    assert!(matches!(err, Error::ReadOnly), "{err:?}");
    assert_eq!(err.to_string(), READ_ONLY_MESSAGE);
}
