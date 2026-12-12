//! Sign-in for the native app, with no GPUI in it (NF-24). A person signs in with the code emailed
//! to them (never a session from a URL). The session lives in the Keychain under the native app's
//! own service, is restored on launch, refreshed within a minute of expiry and once after a 401,
//! and every change goes out on a channel. A refresh token the server no longer knows signs out
//! (forced); being offline never does. Tokens are never logged.

mod copy_impl;
pub mod copy {
    pub use crate::copy_impl::*;
}
mod store;

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use serde_json::json;
use tokio::sync::broadcast;

pub use store::{KeychainStore, LockedStore, MemoryStore, Session, SessionStore, StoreError, User};

/// A token is refreshed when it expires within this many seconds.
pub const REFRESH_WINDOW: i64 = 60;

/// What changed.
#[derive(Clone, Debug)]
pub enum AuthEvent {
    Restored(Session),
    SignedIn(Session),
    Refreshed(Session),
    /// `forced`: the server ended the session (the app keeps unsent work for the next sign-in).
    SignedOut {
        forced: bool,
    },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum AuthError {
    SignedOut,
    /// The network or the server is unreachable: still signed in, try again later.
    Offline,
    /// The server refused (a wrong or expired code): its message.
    Refused(String),
}

/// A failed code request: Auth's message, plus its error code and HTTP status when it sent them.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OtpSendError {
    pub message: String,
    pub code: Option<String>,
    pub status: Option<u16>,
}

/// A signed-in result: the session, and whether this person was first confirmed by this code.
#[derive(Clone, Debug)]
pub struct Verified {
    pub session: Session,
    pub is_new_user: bool,
}

/// What time it is (unix seconds); a test pins it.
pub trait Clock: Send + Sync {
    fn now(&self) -> i64;
}

pub struct SystemClock;

impl Clock for SystemClock {
    fn now(&self) -> i64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_secs() as i64)
    }
}

/// A clock that stays where it is put.
pub struct FixedClock(Mutex<i64>);

impl FixedClock {
    pub fn at(now: i64) -> Self {
        Self(Mutex::new(now))
    }
    pub fn set(&self, now: i64) {
        if let Ok(mut t) = self.0.lock() {
            *t = now;
        }
    }
}

impl Clock for FixedClock {
    fn now(&self) -> i64 {
        self.0.lock().map_or(0, |t| *t)
    }
}

#[derive(Deserialize)]
struct WireUser {
    id: String,
    email: Option<String>,
    email_confirmed_at: Option<String>,
}

#[derive(Deserialize)]
struct WireSession {
    access_token: String,
    refresh_token: String,
    expires_at: Option<i64>,
    expires_in: Option<i64>,
    user: WireUser,
}

#[derive(Deserialize, Default)]
struct WireError {
    msg: Option<String>,
    message: Option<String>,
    error_description: Option<String>,
    error_code: Option<String>,
    code: Option<serde_json::Value>,
}

impl WireError {
    fn text(&self) -> String {
        self.msg
            .clone()
            .or_else(|| self.message.clone())
            .or_else(|| self.error_description.clone())
            .unwrap_or_default()
    }
    fn code(&self) -> Option<String> {
        self.error_code.clone().or_else(|| {
            self.code
                .as_ref()
                .and_then(|c| c.as_str().map(String::from))
        })
    }
}

/// RFC 3339 UTC ("2026-11-28T10:00:00Z", fractions allowed) to unix seconds.
fn unix_of(stamp: &str) -> Option<i64> {
    let (date, time) = stamp.split_once('T')?;
    let mut d = date.split('-').map(|p| p.parse::<i64>().ok());
    let (y, m, day) = (d.next()??, d.next()??, d.next()??);
    let time = time.trim_end_matches('Z');
    let time = time.split(['+']).next()?;
    let mut t = time.split(':');
    let (h, mi) = (
        t.next()?.parse::<i64>().ok()?,
        t.next()?.parse::<i64>().ok()?,
    );
    let s = t
        .next()
        .and_then(|s| s.split('.').next())
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(0);
    // Days from the civil date (Howard Hinnant's algorithm).
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    Some(days * 86_400 + h * 3600 + mi * 60 + s)
}

/// Whether requests to `base_url` must go over https: always in a `release` build, except to
/// the local stack (localhost, 127.0.0.1, ::1), which serves plain http.
pub fn https_required(base_url: &str, release: bool) -> bool {
    if !release {
        return false;
    }
    let Ok(url) = reqwest::Url::parse(base_url) else {
        return true;
    };
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    !(url.scheme() == "http" && local)
}

pub struct Auth {
    base: String,
    key: String,
    http: reqwest::Client,
    store: Arc<dyn SessionStore>,
    clock: Arc<dyn Clock>,
    session: Mutex<Option<Session>>,
    /// One refresh at a time; a caller that waited reuses the result.
    refreshing: tokio::sync::Mutex<()>,
    /// Bumped by every sign-in and sign-out: a refresh that started before one does not save.
    generation: AtomicU64,
    events: broadcast::Sender<AuthEvent>,
    /// Local stack only (the app checks): signs in by password when nothing is kept.
    password_login: Option<(String, String)>,
}

/// GoTrue's answers that mean the session is over (anything else is a transient failure).
const DEAD: [&str; 6] = [
    "refresh_token_not_found",
    "refresh_token_already_used",
    "session_not_found",
    "session_expired",
    "user_not_found",
    "user_banned",
];

enum Refresh {
    Fresh(Session),
    Dead,
    Offline,
}

impl Auth {
    pub fn new(
        base_url: &str,
        publishable_key: &str,
        store: Arc<dyn SessionStore>,
        clock: Arc<dyn Clock>,
    ) -> Self {
        let (events, _) = broadcast::channel(32);
        Self {
            base: base_url.trim_end_matches('/').to_string(),
            key: publishable_key.to_string(),
            http: reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(20))
                // A release build never sends a password, code or token in the clear.
                .https_only(https_required(base_url, !cfg!(debug_assertions)))
                .build()
                .expect("the HTTP client builds (TLS backend present)"),
            store,
            clock,
            session: Mutex::new(None),
            refreshing: tokio::sync::Mutex::new(()),
            generation: AtomicU64::new(0),
            events,
            password_login: None,
        }
    }

    /// An agent's local login: `restore` signs in with it when the store holds nothing.
    pub fn with_password_login(mut self, email: &str, password: &str) -> Self {
        self.password_login = Some((email.to_string(), password.to_string()));
        self
    }

    async fn sign_in_password(&self, email: &str, password: &str) -> Option<Session> {
        let generation = self.generation.load(Ordering::SeqCst);
        let res = self
            .http
            .post(self.url("/auth/v1/token?grant_type=password"))
            .header("apikey", &self.key)
            .json(&json!({ "email": email, "password": password }))
            .send()
            .await
            .ok()?;
        if !res.status().is_success() {
            return None;
        }
        let wire: WireSession = res.json().await.ok()?;
        if self.generation.load(Ordering::SeqCst) != generation {
            // Signed out (or in) meanwhile: this answer is stale.
            return None;
        }
        let session = self.session_from(wire);
        self.generation.fetch_add(1, Ordering::SeqCst);
        self.keep(&session);
        self.set(Some(session.clone()));
        Some(session)
    }

    /// Every change, in order. A receiver that falls behind gets `Lagged`: it should then read
    /// `session()` again rather than trust the events it saw.
    pub fn subscribe(&self) -> broadcast::Receiver<AuthEvent> {
        self.events.subscribe()
    }

    /// The session as it stands, without refreshing.
    pub fn session(&self) -> Option<Session> {
        self.session.lock().ok().and_then(|s| s.clone())
    }

    fn set(&self, next: Option<Session>) {
        if let Ok(mut s) = self.session.lock() {
            *s = next;
        }
    }

    fn emit(&self, event: AuthEvent) {
        let _ = self.events.send(event);
    }

    fn url(&self, path: &str) -> String {
        format!("{}{path}", self.base)
    }

    fn session_from(&self, wire: WireSession) -> Session {
        let expires_at = wire
            .expires_at
            .unwrap_or_else(|| self.clock.now() + wire.expires_in.unwrap_or(3600));
        Session {
            access_token: wire.access_token,
            refresh_token: wire.refresh_token,
            expires_at,
            user: User {
                id: wire.user.id,
                email: wire.user.email,
            },
        }
    }

    /// The kept session, on launch. A locked store, no session, or a refresh token the server no
    /// longer knows: signed out. Offline: the kept session stands.
    pub async fn restore(&self) -> Option<Session> {
        let kept = match self.store.load() {
            Ok(Some(kept)) => Some(kept),
            Ok(None) => None,
            Err(_) => return None,
        };
        let Some(kept) = kept else {
            // Nothing kept: an agent's local login (if set) signs in by password.
            let (email, password) = self.password_login.clone()?;
            let s = self.sign_in_password(&email, &password).await?;
            self.emit(AuthEvent::Restored(s.clone()));
            return Some(s);
        };
        self.set(Some(kept.clone()));
        if kept.expires_at - self.clock.now() > REFRESH_WINDOW {
            self.emit(AuthEvent::Restored(kept.clone()));
            return Some(kept);
        }
        let _one = self.refreshing.lock().await;
        match self.refresh(&kept).await {
            Refresh::Fresh(s) => {
                self.emit(AuthEvent::Restored(s.clone()));
                Some(s)
            }
            Refresh::Offline => {
                self.emit(AuthEvent::Restored(kept.clone()));
                Some(kept)
            }
            Refresh::Dead => None,
        }
    }

    /// Asks Auth to email a code. An address nobody invited is refused by the server.
    pub async fn send_code(&self, email: &str) -> Result<(), OtpSendError> {
        let res = self
            .http
            .post(self.url("/auth/v1/otp"))
            .header("apikey", &self.key)
            .json(&json!({ "email": email, "create_user": true }))
            .send()
            .await
            .map_err(|_| OtpSendError {
                message: String::new(),
                code: None,
                status: None,
            })?;
        let status = res.status().as_u16();
        if res.status().is_success() {
            return Ok(());
        }
        let wire: WireError = res.json().await.unwrap_or_default();
        Err(OtpSendError {
            message: wire.text(),
            code: wire.code(),
            status: Some(status),
        })
    }

    /// Signs in with the emailed code. `sent_at` (unix seconds) lets it tell a new person.
    pub async fn verify(
        &self,
        email: &str,
        code: &str,
        sent_at: Option<i64>,
    ) -> Result<Verified, AuthError> {
        let res = self
            .http
            .post(self.url("/auth/v1/verify"))
            .header("apikey", &self.key)
            .json(&json!({ "email": email, "token": code, "type": "email" }))
            .send()
            .await
            .map_err(|_| AuthError::Offline)?;
        let status = res.status();
        if status.is_server_error() || status.as_u16() == 408 {
            return Err(AuthError::Offline);
        }
        if !status.is_success() {
            let wire: WireError = res.json().await.unwrap_or_default();
            return Err(AuthError::Refused(wire.text()));
        }
        let wire: WireSession = res
            .json()
            .await
            .map_err(|_| AuthError::Refused(String::new()))?;
        let confirmed = wire.user.email_confirmed_at.as_deref().and_then(unix_of);
        let is_new_user =
            matches!((sent_at, confirmed), (Some(sent), Some(first)) if first >= sent - 30);
        let session = self.session_from(wire);
        self.generation.fetch_add(1, Ordering::SeqCst);
        self.keep(&session);
        self.set(Some(session.clone()));
        self.emit(AuthEvent::SignedIn(session.clone()));
        Ok(Verified {
            session,
            is_new_user,
        })
    }

    /// Saves to the store, once more if the first try fails (a lost rotated refresh token would
    /// sign the person out on the next launch).
    fn keep(&self, session: &Session) {
        if self.store.save(session).is_err() {
            let _ = self.store.save(session);
        }
    }

    /// Call with `refreshing` held.
    async fn refresh(&self, from: &Session) -> Refresh {
        let generation = self.generation.load(Ordering::SeqCst);
        let sent = self
            .http
            .post(self.url("/auth/v1/token?grant_type=refresh_token"))
            .header("apikey", &self.key)
            .json(&json!({ "refresh_token": from.refresh_token }))
            .send()
            .await;
        let Ok(res) = sent else {
            return Refresh::Offline;
        };
        let status = res.status();
        if status.is_success() {
            let Ok(wire) = res.json::<WireSession>().await else {
                return Refresh::Offline;
            };
            if self.generation.load(Ordering::SeqCst) != generation {
                // Signed out (or in again) meanwhile: this answer is for a session that is gone.
                return Refresh::Dead;
            }
            let s = self.session_from(wire);
            self.keep(&s);
            self.set(Some(s.clone()));
            self.emit(AuthEvent::Refreshed(s.clone()));
            return Refresh::Fresh(s);
        }
        let dead_status = matches!(status.as_u16(), 400 | 401 | 403);
        let wire: WireError = res.json().await.unwrap_or_default();
        let code = wire.code().unwrap_or_default();
        let dead = dead_status
            && (DEAD.contains(&code.as_str())
                || wire.text().to_lowercase().contains("invalid refresh token"));
        if dead && self.generation.load(Ordering::SeqCst) == generation {
            // The server no longer knows this refresh token: the session is over.
            self.generation.fetch_add(1, Ordering::SeqCst);
            let _ = self.store.clear();
            self.set(None);
            self.emit(AuthEvent::SignedOut { forced: true });
            return Refresh::Dead;
        }
        Refresh::Offline
    }

    /// A token good for at least a minute, refreshing first when it is not.
    pub async fn access_token(&self) -> Result<String, AuthError> {
        let current = self.session().ok_or(AuthError::SignedOut)?;
        if current.expires_at - self.clock.now() > REFRESH_WINDOW {
            return Ok(current.access_token);
        }
        let _one = self.refreshing.lock().await;
        // Someone else may have refreshed while this caller waited.
        let now = self.session().ok_or(AuthError::SignedOut)?;
        if now.expires_at - self.clock.now() > REFRESH_WINDOW {
            return Ok(now.access_token);
        }
        match self.refresh(&now).await {
            Refresh::Fresh(s) => Ok(s.access_token),
            Refresh::Dead => Err(AuthError::SignedOut),
            Refresh::Offline => Err(AuthError::Offline),
        }
    }

    /// A request came back 401 with `used`: refresh once (a stale 401 reuses the newer token).
    pub async fn after_unauthorized(&self, used: &str) -> Result<String, AuthError> {
        let _one = self.refreshing.lock().await;
        let now = self.session().ok_or(AuthError::SignedOut)?;
        if now.access_token != used {
            return Ok(now.access_token);
        }
        match self.refresh(&now).await {
            Refresh::Fresh(s) => Ok(s.access_token),
            Refresh::Dead => Err(AuthError::SignedOut),
            Refresh::Offline => Err(AuthError::Offline),
        }
    }

    /// Signs out on this device: tells Auth (best effort) and forgets the session.
    pub async fn sign_out(&self) {
        let session = self.end_local();
        if let Some(s) = session {
            self.revoke(&s).await;
        }
    }

    /// Ends the session on this device at once: the Keychain entry goes, a refresh in flight saves
    /// nothing, and a restore started after this finds nobody. Returns the session that ended, for
    /// [`Auth::revoke`].
    pub fn end_local(&self) -> Option<Session> {
        // Any refresh in flight finds a new generation and saves nothing.
        self.generation.fetch_add(1, Ordering::SeqCst);
        let session = self.session();
        let _ = self.store.clear();
        self.set(None);
        self.emit(AuthEvent::SignedOut { forced: false });
        session
    }

    /// Tells the server the session is over (best effort: offline, it simply expires).
    pub async fn revoke(&self, session: &Session) {
        let _ = self
            .http
            .post(self.url("/auth/v1/logout"))
            .header("apikey", &self.key)
            .bearer_auth(&session.access_token)
            .send()
            .await;
    }
}
