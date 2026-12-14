//! The `preferences` domain of `user_preferences`, following the person (`prefs-sync.ts`): the
//! value Tasks keeps there (folds, the sidebar, the Inbox, onboarding) and its sync metadata,
//! reconciled on sign-in and on reconnect, pushed on every change.
//!
//! The traps this file exists for:
//!   - **Owner-aware last write wins.** The local copy names the person it belongs to; a different
//!     person's copy is replaced by the account's (or the defaults), never pushed into their row.
//!   - **Stamps compare as instants**: Postgres echoes `timestamptz` in its own text, so text
//!     comparison would be wrong. An unreadable stamp is the oldest.
//!   - **The server keeps the newer stamp on every write** (`prefs_op_set`): an answer carrying a
//!     newer copy than ours means another device won, and that copy stands. A refusal is never
//!     "fixed" by resending.
//!   - **A failed read is not "no row"**: it touches nothing, so a seed can't overwrite the
//!     account's real copy.
//!
//! Not ported: parking another person's unsynced change when someone else signs in on the device
//! (509-3); the device then keeps only the newest person's copy.

// A failed read or write carries no detail the caller acts on: `Err(())` means "touch nothing".
#![allow(clippy::result_unit_err)]

use jiff::Timestamp;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// The account's copy of the domain.
#[derive(Clone, Debug, PartialEq)]
pub struct CloudDomain {
    pub value: Value,
    pub updated_at: String,
}

/// Who the local copy belongs to, when it was written, and whether it still owes the server.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct SyncMeta {
    pub user_id: Option<String>,
    pub updated_at: Option<String>,
    pub dirty: bool,
}

/// The device's copy: the value and its metadata.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct LocalPrefs {
    pub value: Value,
    pub meta: SyncMeta,
}

/// The two calls: read the domain, write it (last write wins on the server).
#[allow(async_fn_in_trait)]
pub trait PrefsServer {
    /// None: no row, or an empty domain (never synced). Err: the read failed.
    async fn read(&self) -> Result<Option<CloudDomain>, ()>;
    /// The row as saved afterwards. Err: offline, refused or signed out.
    async fn write(&self, value: &Value, updated_at: &str) -> Result<Option<CloudDomain>, ()>;
}

fn millis(stamp: &str) -> i128 {
    let s = stamp.trim();
    if let Ok(t) = s.parse::<Timestamp>() {
        return t.as_millisecond() as i128 * 1000 + (t.subsec_microsecond() % 1000) as i128;
    }
    // Postgres' own text: "2026-11-29 11:00:00+01" (a space, an hour-only offset).
    let fixed = s.replacen(' ', "T", 1);
    let fixed = match fixed.rfind(['+', '-']) {
        Some(i) if i > 10 && fixed[i + 1..].len() == 2 => format!("{fixed}:00"),
        _ => fixed,
    };
    fixed.parse::<Timestamp>().map_or(0, |t| {
        t.as_millisecond() as i128 * 1000 + (t.subsec_microsecond() % 1000) as i128
    })
}

/// Whether stamp `a` is a later instant than `b`.
pub fn is_newer(a: &str, b: &str) -> bool {
    millis(a) > millis(b)
}

fn stamp_or_zero(s: &Option<String>) -> i128 {
    s.as_deref().map_or(0, millis)
}

/// The current time as the client's write stamp.
pub fn now_iso() -> String {
    Timestamp::now().to_string()
}

async fn push<S: PrefsServer>(s: &S, local: &mut LocalPrefs, user: &str, value: Value, at: String) {
    match s.write(&value, &at).await {
        Ok(Some(saved)) if is_newer(&saved.updated_at, &at) => {
            // Another device saved a newer copy in between: that one stands.
            local.value = saved.value;
            local.meta = SyncMeta {
                user_id: Some(user.into()),
                updated_at: Some(saved.updated_at),
                dirty: false,
            };
        }
        Ok(_) => {
            local.value = value;
            local.meta = SyncMeta {
                user_id: Some(user.into()),
                updated_at: Some(at),
                dirty: false,
            };
        }
        Err(()) => {
            local.value = value;
            local.meta = SyncMeta {
                user_id: Some(user.into()),
                updated_at: Some(at),
                dirty: true,
            };
        }
    }
}

/// Reconcile on sign-in and on reconnect. Err: the read failed and nothing changed (retry later).
pub async fn reconcile<S: PrefsServer>(
    s: &S,
    local: &mut LocalPrefs,
    user: &str,
    defaults: &Value,
) -> Result<(), ()> {
    let cloud = s.read().await?;
    let cloud = cloud.filter(|c| c.value.as_object().is_some_and(|o| !o.is_empty()));
    let owned = local.meta.user_id.as_deref() == Some(user);
    let anonymous = local.meta.user_id.is_none();
    match cloud {
        Some(c) => {
            if owned && stamp_or_zero(&local.meta.updated_at) > millis(&c.updated_at) {
                let (value, at) = (
                    local.value.clone(),
                    local.meta.updated_at.clone().unwrap_or_default(),
                );
                push(s, local, user, value, at).await;
            } else {
                local.value = c.value;
                local.meta = SyncMeta {
                    user_id: Some(user.into()),
                    updated_at: Some(c.updated_at),
                    dirty: false,
                };
            }
        }
        None if owned || anonymous => {
            let at = local.meta.updated_at.clone().unwrap_or_else(now_iso);
            let value = local.value.clone();
            push(s, local, user, value, at).await;
        }
        None => {
            // Another person's values are on the device: this person starts from the defaults.
            push(s, local, user, defaults.clone(), now_iso()).await;
        }
    }
    Ok(())
}

/// A local change: shown at once, stamped now, pushed (kept owed when it fails). Signed out, it
/// stays anonymous and is adopted at the next sign-in when the account has no copy of its own.
pub async fn push_local_change<S: PrefsServer>(
    s: &S,
    local: &mut LocalPrefs,
    user: Option<&str>,
    value: Value,
    at: &str,
) {
    let Some(user) = user else {
        local.value = value;
        local.meta = SyncMeta {
            user_id: None,
            updated_at: Some(at.into()),
            dirty: true,
        };
        return;
    };
    push(s, local, user, value, at.to_string()).await;
}
