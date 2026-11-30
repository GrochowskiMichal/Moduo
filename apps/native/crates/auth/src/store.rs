//! Where the session is kept: the macOS Keychain under the native app's own service (never the
//! Tauri app's), or a memory double for tests. A store that cannot be read (a locked Keychain)
//! reads as signed out.

use std::sync::Mutex;

use serde::{Deserialize, Serialize};

/// The signed-in person, as the app needs them.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct User {
    pub id: String,
    pub email: Option<String>,
}

/// A session: the tokens and when the access token expires (unix seconds).
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Session {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_at: i64,
    pub user: User,
}

/// Never prints a token.
impl std::fmt::Debug for Session {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Session")
            .field("user", &self.user)
            .field("expires_at", &self.expires_at)
            .finish_non_exhaustive()
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum StoreError {
    /// The Keychain is locked or refused: treat as signed out.
    Unavailable,
    /// What was stored does not read as a session.
    Corrupt,
}

pub trait SessionStore: Send + Sync {
    fn load(&self) -> Result<Option<Session>, StoreError>;
    fn save(&self, session: &Session) -> Result<(), StoreError>;
    fn clear(&self) -> Result<(), StoreError>;
}

/// A store in memory, for tests.
#[derive(Default)]
pub struct MemoryStore(Mutex<Option<Session>>);

impl SessionStore for MemoryStore {
    fn load(&self) -> Result<Option<Session>, StoreError> {
        Ok(self.0.lock().map_err(|_| StoreError::Unavailable)?.clone())
    }
    fn save(&self, session: &Session) -> Result<(), StoreError> {
        *self.0.lock().map_err(|_| StoreError::Unavailable)? = Some(session.clone());
        Ok(())
    }
    fn clear(&self) -> Result<(), StoreError> {
        *self.0.lock().map_err(|_| StoreError::Unavailable)? = None;
        Ok(())
    }
}

/// A store that is always locked, for tests.
pub struct LockedStore;

impl SessionStore for LockedStore {
    fn load(&self) -> Result<Option<Session>, StoreError> {
        Err(StoreError::Unavailable)
    }
    fn save(&self, _: &Session) -> Result<(), StoreError> {
        Err(StoreError::Unavailable)
    }
    fn clear(&self) -> Result<(), StoreError> {
        Err(StoreError::Unavailable)
    }
}

/// The login Keychain, one item: account "session" under this app's service.
pub struct KeychainStore {
    service: &'static str,
}

const ACCOUNT: &str = "session";

impl KeychainStore {
    pub fn new(service: &'static str) -> Self {
        Self { service }
    }

    /// This build's service (`moduo-config`): never the Tauri app's.
    pub fn for_this_build() -> Self {
        Self::new(moduo_config::identity::current().keychain_service)
    }

    pub fn service(&self) -> &'static str {
        self.service
    }

    fn entry(&self) -> Result<keyring::Entry, StoreError> {
        keyring::Entry::new(self.service, ACCOUNT).map_err(|_| StoreError::Unavailable)
    }
}

impl SessionStore for KeychainStore {
    fn load(&self) -> Result<Option<Session>, StoreError> {
        match self.entry()?.get_password() {
            Ok(json) => serde_json::from_str(&json)
                .map(Some)
                .map_err(|_| StoreError::Corrupt),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err(StoreError::Unavailable),
        }
    }
    fn save(&self, session: &Session) -> Result<(), StoreError> {
        let json = serde_json::to_string(session).map_err(|_| StoreError::Corrupt)?;
        self.entry()?
            .set_password(&json)
            .map_err(|_| StoreError::Unavailable)
    }
    fn clear(&self) -> Result<(), StoreError> {
        match self.entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err(StoreError::Unavailable),
        }
    }
}
