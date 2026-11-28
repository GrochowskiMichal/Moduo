//! How a session ends (`auth-provider.tsx`, `account-section.tsx`, `min-build.ts`). Log out shows
//! the sign-in screen first, then ends the session (the Keychain entry goes), wipes this person's
//! device copies and forgets their remembered workspaces; what still waits to sync stays for their
//! next sign-in here. A forced sign-out (the server refused the refresh token) does the same
//! without the request. A deleted account (its profile read finds no row) signs out. Nothing here
//! waits on the network before the screen changes, so it all works offline.

use std::sync::{Arc, Mutex};

use moduo_auth::Auth;
use moduo_supabase::{Client, Error};
use moduo_ui::gpui::Global;
use serde_json::Value;

use crate::workspaces::WorkspaceStore;

/// A store of one person's data on this device (spec 2's Tasks store registers itself).
pub trait DeviceData: Send + Sync {
    /// Changes of this person's that have not reached the server yet.
    fn waiting(&self, user: &str) -> usize;
    /// Drops this person's copy; with `keep_waiting`, what still waits to sync stays.
    fn wipe(&self, user: &str, keep_waiting: bool);
}

/// Every device store, so sign-out reaches them all.
#[derive(Clone, Default)]
pub struct DeviceDataRegistry(Arc<Mutex<Vec<Arc<dyn DeviceData>>>>);

impl Global for DeviceDataRegistry {}

impl DeviceDataRegistry {
    pub fn register(&self, data: Arc<dyn DeviceData>) {
        if let Ok(mut all) = self.0.lock() {
            all.push(data);
        }
    }

    fn each(&self) -> Vec<Arc<dyn DeviceData>> {
        self.0.lock().map(|all| all.clone()).unwrap_or_default()
    }

    pub fn waiting(&self, user: &str) -> usize {
        self.each().iter().map(|d| d.waiting(user)).sum()
    }

    pub fn wipe(&self, user: &str, keep_waiting: bool) {
        for d in self.each() {
            d.wipe(user, keep_waiting);
        }
    }
}

/// The words before a log out that would leave changes behind (`account-section.tsx`).
pub fn waiting_message(n: usize) -> String {
    if n == 1 {
        "1 change hasn't synced yet.".into()
    } else {
        format!("{n} changes haven't synced yet.")
    }
}

pub const WAITING_DETAIL: &str =
    "It stays on this device and syncs the next time you sign in here.";

/// The signed-in person and what their session touches.
pub struct Session {
    pub auth: Arc<Auth>,
    pub client: Client,
    pub store: Arc<WorkspaceStore>,
    pub data: DeviceDataRegistry,
    pub user_id: String,
}

fn clear_device(s: &Session) {
    s.data.wipe(&s.user_id, true);
    if let Err(e) = s.store.forget(&s.user_id) {
        tracing::warn!("remembered workspaces not forgotten: {e}");
    }
}

/// The person chose Log out: the sign-in screen first, then the session ends.
pub async fn log_out(s: &Session, navigate: impl FnOnce()) {
    navigate();
    // Clears the Keychain entry before it tries the server, so offline is the same.
    s.auth.sign_out().await;
    clear_device(s);
}

/// The server ended the session (a refused refresh token): what waits stays.
pub fn forced_sign_out(s: &Session, navigate: impl FnOnce()) {
    navigate();
    clear_device(s);
}

/// What a profile read says about the account.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AccountCheck {
    Exists,
    /// The read worked and found no row (PGRST116): the account was deleted elsewhere.
    Gone,
    /// Offline or an outage: proves nothing.
    Unknown,
}

/// Reads the person's profile; a deleted account is signed out.
pub async fn check_account(s: &Session) -> AccountCheck {
    let read = s
        .client
        .from("profiles")
        .select("id,plan_tier")
        .eq("id", &s.user_id)
        .single::<Value>()
        .await;
    match read {
        Ok(_) => AccountCheck::Exists,
        Err(Error::NotFound) => {
            s.auth.sign_out().await;
            clear_device(s);
            AccountCheck::Gone
        }
        Err(_) => AccountCheck::Unknown,
    }
}

/// Reads `app_settings.min_build` and gates the client's saves on it. None when unset or unreadable
/// (an unreadable setting never holds anyone back).
pub async fn read_min_build(client: &Client) -> Option<String> {
    let read = client
        .from("app_settings")
        .select("value")
        .eq("key", "min_build")
        .single::<Value>()
        .await;
    let min = read
        .ok()
        .and_then(|row| row.get("value").and_then(Value::as_str).map(str::to_string));
    if min.is_some() {
        client.set_min_build(min.as_deref());
    }
    min
}
