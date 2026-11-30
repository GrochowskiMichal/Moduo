//! The synced `preferences` domain in the app (NT-19): the device's copy in
//! `preferences-sync.json` (value, owner, write time, owed), reconciled with the account's copy at
//! each sign-in and pushed on each change through `prefs_op_set`. Tasks reads its folds from here
//! (`tasksFolds`, the same shape as the web app's, so a fold follows the person to every device).

use std::cell::RefCell;
use std::path::Path;
use std::rc::Rc;

use moduo_supabase::Client;
use moduo_ui::gpui::{App, BorrowAppContext, Global};
use serde_json::{json, Map, Value};

use crate::prefs::DeviceStore;
use crate::prefs_sync::{
    now_iso, push_local_change, reconcile, CloudDomain, LocalPrefs, PrefsServer,
};

/// The newest Lists' folds the domain keeps (`TASKS_FOLDS_KEEP`).
pub const TASKS_FOLDS_KEEP: usize = 300;

/// The signed-in person's calls (`user_preferences`, `prefs_op_set`).
pub struct ClientPrefs {
    pub client: Client,
    pub user_id: String,
}

fn domain_of(row: &Value) -> Option<CloudDomain> {
    let value = row.get("preferences")?.clone();
    let updated_at = row.get("preferences_updated_at")?.as_str()?.to_string();
    Some(CloudDomain { value, updated_at })
}

impl PrefsServer for ClientPrefs {
    async fn read(&self) -> Result<Option<CloudDomain>, ()> {
        let rows: Vec<Value> = self
            .client
            .from("user_preferences")
            .select("preferences,preferences_updated_at")
            .eq("user_id", &self.user_id)
            .fetch()
            .await
            .map_err(|_| ())?;
        Ok(rows.first().and_then(domain_of))
    }

    async fn write(&self, value: &Value, updated_at: &str) -> Result<Option<CloudDomain>, ()> {
        if self.client.read_only() {
            return Err(());
        }
        let row: Value = self
            .client
            .rpc(
                "prefs_op_set",
                json!({ "p_domain": "preferences", "p_value": value, "p_updated_at": updated_at }),
            )
            .await
            .map_err(|_| ())?;
        Ok(domain_of(&row))
    }
}

struct State {
    local: LocalPrefs,
    store: Option<DeviceStore<LocalPrefs>>,
    user: Option<String>,
    client: Option<Client>,
    /// The device's copy is the one to read: nobody is signed in, or the sign-in's reconcile has
    /// finished (or failed). False in between, when the account's copy may still replace it.
    ready: bool,
}

/// The app's copy of the domain (a global). Observers hear every change (`observe_global`).
#[derive(Clone)]
pub struct SyncedPrefs(Rc<RefCell<State>>);

impl Global for SyncedPrefs {}

impl SyncedPrefs {
    pub fn init(cx: &mut App, data_dir: &Path) {
        let store = DeviceStore::new(data_dir.join("preferences-sync.json"));
        let local = store.load();
        cx.set_global(Self(Rc::new(RefCell::new(State {
            local,
            store: Some(store),
            user: None,
            client: None,
            ready: true,
        }))));
    }

    /// Reconciled with the account's copy (or nobody signed in): what the domain says now is what
    /// the person has. A decision made once per person (Tasks' welcome) waits for it; observers
    /// hear it flip.
    pub fn ready(cx: &App) -> bool {
        Self::get(cx).is_some_and(|p| p.0.borrow().ready)
    }

    fn get(cx: &App) -> Option<Self> {
        cx.try_global::<Self>().cloned()
    }

    /// The domain's value now.
    pub fn value(cx: &App) -> Value {
        Self::get(cx).map_or(Value::Null, |p| p.0.borrow().local.value.clone())
    }

    fn save(&self) {
        let s = self.0.borrow();
        if let Some(store) = &s.store {
            if let Err(e) = store.save(&s.local) {
                tracing::warn!("preferences-sync.json not saved: {e}");
            }
        }
    }

    fn changed(cx: &mut App) {
        cx.update_global::<Self, _>(|_, _| {});
    }

    /// Signed in: reconcile with the account's copy (offline: the device's copy stands; the next
    /// change or sign-in tries again).
    pub fn signed_in(cx: &mut App, user: &str, client: Client) {
        let Some(me) = Self::get(cx) else { return };
        let local = {
            let mut s = me.0.borrow_mut();
            s.user = Some(user.into());
            s.client = Some(client.clone());
            s.ready = false;
            s.local.clone()
        };
        let stamp = local.meta.updated_at.clone();
        let server = ClientPrefs {
            client,
            user_id: user.into(),
        };
        let user = user.to_string();
        let task = crate::runtime::spawn_io(cx, async move {
            let mut local = local;
            let ok = reconcile(&server, &mut local, &user, &json!({}))
                .await
                .is_ok();
            (ok, local, user)
        });
        cx.spawn(async move |cx| {
            let (ok, local, user) = task.await;
            cx.update(|cx| {
                let Some(me) = Self::get(cx) else { return };
                let took = {
                    let mut s = me.0.borrow_mut();
                    // Signed out meanwhile: that sign-in is over.
                    if s.user.as_deref() != Some(user.as_str()) {
                        return;
                    }
                    // Done, or failed (offline: the device's copy stands): ready either way.
                    s.ready = true;
                    // Changed here meanwhile: the newer local change stands.
                    let take = ok && s.local.meta.updated_at == stamp;
                    if take {
                        s.local = local;
                    }
                    take
                };
                if took {
                    me.save();
                }
                Self::changed(cx);
            });
        })
        .detach();
    }

    /// Signed out: nothing more is pushed for that person.
    pub fn signed_out(cx: &mut App) {
        if let Some(me) = Self::get(cx) {
            let mut s = me.0.borrow_mut();
            s.user = None;
            s.client = None;
            s.ready = true;
        }
    }

    /// Change the value: shown at once, saved on the device, pushed to the account.
    pub fn update(cx: &mut App, f: impl FnOnce(&mut Value)) {
        let Some(me) = Self::get(cx) else { return };
        let at = now_iso();
        let (value, user, client, before) = {
            let mut s = me.0.borrow_mut();
            let mut value = s.local.value.clone();
            if !value.is_object() {
                value = Value::Object(Map::new());
            }
            f(&mut value);
            let before = s.local.clone();
            s.local.value = value.clone();
            s.local.meta.updated_at = Some(at.clone());
            s.local.meta.dirty = true;
            if s.user.is_some() {
                s.local.meta.user_id = s.user.clone();
            }
            (value, s.user.clone(), s.client.clone(), before)
        };
        me.save();
        Self::changed(cx);
        let (Some(user), Some(client)) = (user, client) else {
            return;
        };
        let server = ClientPrefs {
            client,
            user_id: user.clone(),
        };
        let task = crate::runtime::spawn_io(cx, async move {
            let mut local = before;
            push_local_change(&server, &mut local, Some(&user), value, &at).await;
            (local, at)
        });
        cx.spawn(async move |cx| {
            let (local, at) = task.await;
            cx.update(|cx| {
                let Some(me) = Self::get(cx) else { return };
                {
                    let mut s = me.0.borrow_mut();
                    // Only the newest change settles.
                    if s.local.meta.updated_at.as_deref() != Some(at.as_str()) {
                        return;
                    }
                    s.local = local;
                }
                me.save();
                Self::changed(cx);
            });
        })
        .detach();
    }
}

/// This person's project order in a workspace (`tasksSidebar.projectOrder[workspace]`, MOD-38).
pub fn project_order(value: &Value, workspace: &str) -> Vec<String> {
    value["tasksSidebar"]["projectOrder"][workspace]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default()
}

/// Write this person's project order (empty: the workspace's).
pub fn set_project_order(value: &mut Value, workspace: &str, ids: &[String]) {
    if !value.is_object() {
        *value = Value::Object(Map::new());
    }
    let sidebar = &mut value["tasksSidebar"];
    if !sidebar.is_object() {
        *sidebar = Value::Object(Map::new());
    }
    let order = &mut sidebar["projectOrder"];
    if !order.is_object() {
        *order = Value::Object(Map::new());
    }
    if let Some(o) = order.as_object_mut() {
        if ids.is_empty() {
            o.remove(workspace);
        } else {
            o.insert(workspace.into(), json!(ids));
        }
    }
}

/// One List's folds from the domain (`tasksFolds[key].folds`).
pub fn tasks_folds(value: &Value, key: &str) -> moduo_tasks_core::folds::FoldChoices {
    value
        .pointer(&format!(
            "/tasksFolds/{}",
            key.replace('~', "~0").replace('/', "~1")
        ))
        .and_then(|e| e.get("folds"))
        .and_then(|f| f.as_object())
        .map(|o| {
            o.iter()
                .filter_map(|(k, v)| v.as_bool().map(|b| (k.clone(), b)))
                .collect()
        })
        .unwrap_or_default()
}

/// Write one fold into the domain: the List's entry moves to now, the newest kept.
pub fn set_tasks_fold(value: &mut Value, key: &str, group: &str, folded: bool, at: &str) {
    let Some(root) = value.as_object_mut() else {
        return;
    };
    let all = root
        .entry("tasksFolds")
        .or_insert_with(|| Value::Object(Map::new()));
    if !all.is_object() {
        *all = Value::Object(Map::new());
    }
    let Some(all) = all.as_object_mut() else {
        return;
    };
    let mut folds = all
        .get(key)
        .and_then(|e| e.get("folds"))
        .and_then(|f| f.as_object())
        .cloned()
        .unwrap_or_default();
    folds.remove(group);
    folds.insert(group.into(), Value::Bool(folded));
    all.insert(key.into(), json!({ "at": at, "folds": folds }));
    if all.len() > TASKS_FOLDS_KEEP {
        let mut by_age: Vec<(String, String)> = all
            .iter()
            .map(|(k, v)| {
                (
                    k.clone(),
                    v.get("at")
                        .and_then(|a| a.as_str())
                        .unwrap_or("")
                        .to_string(),
                )
            })
            .collect();
        // Newest first.
        by_age.sort_by(|a, b| {
            use crate::prefs_sync::is_newer;
            use std::cmp::Ordering;
            if is_newer(&a.1, &b.1) {
                Ordering::Less
            } else if is_newer(&b.1, &a.1) {
                Ordering::Greater
            } else {
                Ordering::Equal
            }
        });
        for (k, _) in by_age.into_iter().skip(TASKS_FOLDS_KEEP) {
            all.remove(&k);
        }
    }
}
