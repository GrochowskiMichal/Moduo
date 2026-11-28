//! NF-27: workspaces after sign-in. The last selected reopens, else the first; with none, one name
//! creates the first; an empty answer never replaces a remembered list; a remembered workspace that
//! is gone falls back; create runs only while the list is still empty; a "none" permission hides
//! the module.

use std::path::PathBuf;
use std::sync::Arc;

use moduo_app::workspaces::{create_first, load, Module, WorkspaceStore};
use moduo_auth::{Auth, FixedClock, MemoryStore, Session, SessionStore, User};
use moduo_supabase::testing::Fake;
use moduo_supabase::Client;

const LIST: &str = "/rest/v1/workspaces";

fn row(id: &str, name: &str, owner: &str, member: &str) -> String {
    format!(
        r#"{{"id":"{id}","name":"{name}","owner_id":"{owner}","deleted_at":null,"workspace_members":[{member}]}}"#
    )
}

fn me_as(role: &str, perms: &str) -> String {
    format!(r#"{{"user_id":"u-1","role":"{role}","perms":{perms}}}"#)
}

async fn client(fake: &Fake) -> Client {
    let store = Arc::new(MemoryStore::default());
    store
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
        store,
        Arc::new(FixedClock::at(1_900_000_000)),
    ));
    auth.restore().await.unwrap();
    Client::new(&fake.url, "k", auth)
}

fn dir(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("moduo-ws-test-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

#[tokio::test]
async fn reopens_the_last_falls_back_to_the_first_creates_the_first() {
    let fake = Fake::start().await;
    let store = WorkspaceStore::new(dir("reopen"));
    let all = format!(
        "[{},{}]",
        row("w-1", "Alpha", "u-1", ""),
        row("w-2", "Beta", "u-1", "")
    );
    fake.answer(LIST, 200, &all);
    let c = client(&fake).await;

    let first = load(&c, "u-1", &store).await.unwrap();
    assert_eq!(
        first.selected.as_ref().map(|w| w.id.as_str()),
        Some("w-1"),
        "nothing remembered: the first"
    );
    store.select("u-1", "w-2").unwrap();
    let again = load(&c, "u-1", &store).await.unwrap();
    assert_eq!(
        again.selected.as_ref().map(|w| w.name.as_str()),
        Some("Beta"),
        "the last selected reopens"
    );

    // A person with none creates the first with one name.
    let fresh = WorkspaceStore::new(dir("create"));
    fake.answer(LIST, 200, "[]");
    let none = load(&c, "u-2", &fresh).await.unwrap();
    assert!(
        none.list.is_empty() && none.selected.is_none(),
        "no workspace: onboarding"
    );
    fake.answer(LIST, 201, &format!("[{}]", row("w-9", "Studio", "u-1", "")));
    let made = create_first(&c, "u-1", "  Studio  ").await.unwrap();
    assert!(made, "created");
    let insert = fake
        .all()
        .into_iter()
        .find(|s| s.method == "POST" && s.path == LIST)
        .expect("an insert");
    assert!(
        insert.body.contains("\"name\":\"Studio\"") && insert.body.contains("\"owner_id\":\"u-1\""),
        "{}",
        insert.body
    );
}

#[tokio::test]
async fn an_empty_answer_keeps_the_remembered_list() {
    let fake = Fake::start().await;
    let store = WorkspaceStore::new(dir("empty"));
    fake.answer(LIST, 200, &format!("[{}]", row("w-1", "Alpha", "u-1", "")));
    let c = client(&fake).await;
    load(&c, "u-1", &store).await.unwrap();
    fake.answer(LIST, 200, "[]");
    let after = load(&c, "u-1", &store).await.unwrap();
    assert_eq!(
        after.list.len(),
        1,
        "an empty list proves nothing: the remembered one stays"
    );
    assert_eq!(after.selected.unwrap().id, "w-1");

    // Offline: the remembered list opens.
    let offline = c.with_base("http://127.0.0.1:9");
    let away = load(&offline, "u-1", &store).await.unwrap();
    assert_eq!(away.list.len(), 1, "offline, the remembered list is used");
    // Someone else never reads it.
    let other = load(&offline, "u-2", &store).await;
    assert!(other.is_err(), "another person's list is not theirs");
}

#[tokio::test]
async fn a_remembered_workspace_that_is_gone_falls_back() {
    let fake = Fake::start().await;
    let store = WorkspaceStore::new(dir("gone"));
    let c = client(&fake).await;
    fake.answer(
        LIST,
        200,
        &format!(
            "[{},{}]",
            row("w-1", "Alpha", "u-1", ""),
            row("w-2", "Beta", "u-1", "")
        ),
    );
    load(&c, "u-1", &store).await.unwrap();
    store.select("u-1", "w-2").unwrap();
    fake.answer(LIST, 200, &format!("[{}]", row("w-1", "Alpha", "u-1", "")));
    let after = load(&c, "u-1", &store).await.unwrap();
    assert_eq!(
        after.selected.unwrap().id,
        "w-1",
        "the selection that went away falls back to the first"
    );
    assert_eq!(
        store.selected("u-1").as_deref(),
        Some("w-1"),
        "and the fallback is remembered"
    );
}

#[tokio::test]
async fn create_runs_only_when_the_list_is_still_empty() {
    let fake = Fake::start().await;
    let c = client(&fake).await;
    // A workspace appeared meanwhile (an invite accepted elsewhere).
    fake.answer(LIST, 200, &format!("[{}]", row("w-1", "Alpha", "u-1", "")));
    let made = create_first(&c, "u-1", "Mine").await.unwrap();
    assert!(!made, "nothing created");
    assert!(
        fake.all().iter().all(|s| s.method != "POST"),
        "no insert went out"
    );
}

#[tokio::test]
async fn permissions_none_hides_the_module() {
    let fake = Fake::start().await;
    let store = WorkspaceStore::new(dir("perms"));
    let member = me_as("member", r#"["tasks.view","tasks.edit","notes.view"]"#);
    fake.answer(
        LIST,
        200,
        &format!("[{}]", row("w-1", "Team", "u-9", &member)),
    );
    let c = client(&fake).await;
    let state = load(&c, "u-1", &store).await.unwrap();
    let ws = state.selected.unwrap();
    assert_eq!(
        ws.visible_modules(),
        [Module::Tasks, Module::Notes],
        "calendar, contacts and chat are none: hidden"
    );
    assert_eq!(ws.role, "editor", "member reads as editor");

    // An owner sees every module.
    fake.answer(LIST, 200, &format!("[{}]", row("w-2", "Mine", "u-1", "")));
    let owner = load(&c, "u-1", &store).await.unwrap().selected.unwrap();
    assert_eq!(owner.visible_modules().len(), Module::ALL.len());
}
