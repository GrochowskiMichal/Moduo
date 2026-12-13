//! The synced `preferences` domain in the app (NT-19): the device's copy in
//! `preferences-sync.json` (value, owner, write time, owed), reconciled with the account's copy at
//! each sign-in and pushed on each change through `prefs_op_set`. Tasks reads its folds from here
//! (`tasksFolds`, the same shape as the web app's, so a fold follows the person to every device).
//!
//! A plain value held in the window state ([`crate::window::AppState::synced`]); the reconcile and
//! the pushes run on tokio and come back through its [`Inbox`], drained by [`SyncedPrefs::poll`].

use std::collections::BTreeMap;
use std::path::Path;

use moduo_supabase::Client;
use serde_json::{json, Map, Value};

use crate::prefs::sync::{
    now_iso, push_local_change, reconcile, CloudDomain, LocalPrefs, PrefsServer,
};
use crate::prefs::DeviceStore;
use crate::runtime::{Inbox, Io};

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

/// What tokio hands back.
pub enum PrefsMsg {
    /// A sign-in's reconcile finished (`ok` false: it failed and the device's copy stands).
    Reconciled {
        user: String,
        ok: bool,
        local: LocalPrefs,
        /// The local write stamp the reconcile started from.
        stamp: Option<String>,
    },
    /// A change was pushed (or kept owed).
    Pushed { local: LocalPrefs, at: String },
}

/// The app's copy of the domain.
#[derive(Default)]
pub struct SyncedPrefs {
    local: LocalPrefs,
    store: Option<DeviceStore<LocalPrefs>>,
    user: Option<String>,
    client: Option<Client>,
    /// The device's copy is the one to read: nobody is signed in, or the sign-in's reconcile has
    /// finished (or failed). False in between, when the account's copy may still replace it.
    ready: bool,
    inbox: Inbox<PrefsMsg>,
}

impl SyncedPrefs {
    /// The device's copy from `preferences-sync.json`.
    pub fn load(data_dir: &Path) -> Self {
        let store = DeviceStore::new(data_dir.join("preferences-sync.json"));
        Self {
            local: store.load(),
            store: Some(store),
            ready: true,
            ..Self::default()
        }
    }

    /// A copy kept nowhere (a bare window, a test).
    pub fn in_memory() -> Self {
        Self {
            ready: true,
            ..Self::default()
        }
    }

    /// Reconciled with the account's copy (or nobody signed in): what the domain says now is what
    /// the person has. A decision made once per person (Tasks' welcome) waits for it.
    pub fn ready(&self) -> bool {
        self.ready
    }

    /// The domain's value now.
    pub fn value(&self) -> &Value {
        &self.local.value
    }

    /// Saved on the device, off the UI thread (`DeviceStore::save_soon`).
    fn save(&self) {
        if let Some(store) = &self.store {
            store.save_soon(&self.local);
        }
    }

    /// Signed in: reconcile with the account's copy (offline: the device's copy stands; the next
    /// change or sign-in tries again).
    pub fn signed_in(&mut self, io: &Io, user: &str, client: Client) {
        self.user = Some(user.into());
        self.client = Some(client.clone());
        self.ready = false;
        let local = self.local.clone();
        let stamp = local.meta.updated_at.clone();
        let server = ClientPrefs {
            client,
            user_id: user.into(),
        };
        let user = user.to_string();
        io.send_to(
            &self.inbox,
            async move {
                let mut local = local;
                let ok = reconcile(&server, &mut local, &user, &json!({}))
                    .await
                    .is_ok();
                (ok, local, user)
            },
            move |(ok, local, user)| PrefsMsg::Reconciled {
                user,
                ok,
                local,
                stamp,
            },
        );
    }

    /// Signed out: nothing more is pushed for that person.
    pub fn signed_out(&mut self) {
        self.user = None;
        self.client = None;
        self.ready = true;
    }

    /// Change the value: shown at once, saved on the device, pushed to the account.
    pub fn update(&mut self, io: &Io, f: impl FnOnce(&mut Value)) {
        let at = now_iso();
        if !self.local.value.is_object() {
            self.local.value = Value::Object(Map::new());
        }
        f(&mut self.local.value);
        self.local.meta.updated_at = Some(at.clone());
        self.local.meta.dirty = true;
        if self.user.is_some() {
            self.local.meta.user_id = self.user.clone();
        }
        self.save();
        let (Some(user), Some(client)) = (self.user.clone(), self.client.clone()) else {
            return;
        };
        let server = ClientPrefs {
            client,
            user_id: user.clone(),
        };
        let value = self.local.value.clone();
        io.send_to(
            &self.inbox,
            async move {
                // A push sets both the value and its metadata whatever the answer, so it starts
                // from nothing (no copy of the device's state before the change).
                let mut local = LocalPrefs::default();
                push_local_change(&server, &mut local, Some(&user), value, &at).await;
                (local, at)
            },
            |(local, at)| PrefsMsg::Pushed { local, at },
        );
    }

    /// Takes what tokio sent back; true when the value changed.
    pub fn poll(&mut self) -> bool {
        let mut changed = false;
        for msg in self.inbox.drain() {
            changed |= self.apply(msg);
        }
        changed
    }

    fn apply(&mut self, msg: PrefsMsg) -> bool {
        match msg {
            PrefsMsg::Reconciled {
                user,
                ok,
                local,
                stamp,
            } => {
                // Signed out meanwhile: that sign-in is over.
                if self.user.as_deref() != Some(user.as_str()) {
                    return false;
                }
                // Done, or failed (offline: the device's copy stands): ready either way.
                self.ready = true;
                // Changed here meanwhile: the newer local change stands.
                if ok && self.local.meta.updated_at == stamp {
                    self.local = local;
                    self.save();
                }
                true
            }
            PrefsMsg::Pushed { local, at } => {
                // Only the newest change settles.
                if self.local.meta.updated_at.as_deref() != Some(at.as_str()) {
                    return false;
                }
                self.local = local;
                self.save();
                true
            }
        }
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

/// One List's folds from the domain (`tasksFolds[key].folds`; the shape of
/// `moduo_tasks_core::folds::FoldChoices`).
pub fn tasks_folds(value: &Value, key: &str) -> BTreeMap<String, bool> {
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
            use crate::prefs::sync::is_newer;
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
