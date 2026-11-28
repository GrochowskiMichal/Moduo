//! NF-31 (AC15): below the server's minimum build the app shows "Update Moduo", stays readable and
//! refuses saves with the web app's message. The strip cannot be dismissed.

use std::sync::Arc;

use moduo_app::chrome::Person;
use moduo_app::gate::WorkspaceGate;
use moduo_app::session::read_min_build;
use moduo_app::workspaces::WorkspaceStore;
use moduo_auth::{Auth, FixedClock, MemoryStore, Session, SessionStore, User};
use moduo_supabase::testing::Fake;
use moduo_supabase::{Client, Error, READ_ONLY_MESSAGE};
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{self, TestAppContext};

const WORKSPACES: &str =
    r#"[{"id":"w1","name":"Alpha","owner_id":"u-1","deleted_at":null,"workspace_members":[]}]"#;

#[gpui::test]
fn the_strip_shows_below_the_minimum_and_cannot_be_dismissed(cx: &mut TestAppContext) {
    cx.executor().allow_parking();
    cx.update(moduo_ui::init);
    cx.update(moduo_app::runtime::init);
    cx.update(moduo_app::hotkeys::init);
    let fake = cx.update(|cx| moduo_app::runtime::spawn_io(cx, Fake::start()));
    let fake = cx.foreground_executor().block_test(fake);
    fake.answer("/rest/v1/app_settings", 200, r#"{"value":"999.0.0"}"#);
    fake.answer("/rest/v1/workspaces", 200, WORKSPACES);
    let keychain = Arc::new(MemoryStore::default());
    keychain
        .save(&Session {
            access_token: "at-1".into(),
            refresh_token: "rt-1".into(),
            expires_at: 2_000_000_000,
            user: User {
                id: "u-1".into(),
                email: None,
            },
        })
        .unwrap();
    let auth = Arc::new(Auth::new(
        &fake.url,
        "k",
        keychain,
        Arc::new(FixedClock::at(1_900_000_000)),
    ));
    let a = auth.clone();
    let restored =
        cx.update(|cx| moduo_app::runtime::spawn_io(cx, async move { a.restore().await }));
    cx.foreground_executor().block_test(restored).unwrap();
    let client = Client::new(&fake.url, "k", auth);

    let c = client.clone();
    let min =
        cx.update(|cx| moduo_app::runtime::spawn_io(cx, async move { read_min_build(&c).await }));
    assert_eq!(
        cx.foreground_executor().block_test(min).as_deref(),
        Some("999.0.0")
    );
    assert!(
        client.read_only(),
        "below the minimum the client refuses saves"
    );

    let dir = std::env::temp_dir().join(format!("moduo-minbuild-{}", std::process::id()));
    let store = Arc::new(WorkspaceStore::new(dir));
    let gate_client = client.clone();
    let window = cx.add_window(move |window, cx| {
        WorkspaceGate::new(
            gate_client,
            Person {
                id: "u-1".into(),
                name: None,
                email: None,
            },
            store,
            window,
            cx,
        )
    });
    for _ in 0..200 {
        cx.run_until_parked();
        let ready = window
            .update(cx, |_, window, _| {
                window.try_find("update-strip").is_some() && window.try_find("top-bar").is_some()
            })
            .unwrap();
        if ready {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    window
        .update(cx, |_, window, _| {
            let strip = window.find("update-strip");
            assert!(strip.visible());
            assert!(
                strip.label().unwrap_or("").starts_with("Update Moduo."),
                "{:?}",
                strip.label()
            );
            assert!(
                window.try_find("update-strip-dismiss").is_none(),
                "it cannot be dismissed"
            );
            assert!(
                window.try_find("top-bar").is_some(),
                "the app stays readable"
            );
        })
        .unwrap();

    // A save is refused with the web app's message.
    let c = client.clone();
    let write = cx.update(|cx| {
        moduo_app::runtime::spawn_io(cx, async move {
            c.from("tasks")
                .insert(serde_json::json!({"title": "x"}))
                .await
        })
    });
    let err = cx.foreground_executor().block_test(write).unwrap_err();
    assert!(matches!(err, Error::ReadOnly), "{err:?}");
    assert_eq!(err.to_string(), READ_ONLY_MESSAGE);
}
