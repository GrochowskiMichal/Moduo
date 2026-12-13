//! The main window: its one state value, its view, and how async results reach it.
//!
//! The state ([`AppState`]) holds sign-in, then the signed-in session (the workspace gate and,
//! once a workspace opens, the chrome). Networked work runs on tokio ([`Io`]); each piece of state
//! that starts some owns an inbox, and [`poll`] (Rune's `AppSpec::poll`, run at the start of each
//! frame and after each handler) drains them all. The waker from `AppSpec::setup` wakes the window
//! when a result arrives, so nothing polls on a timer.

use std::path::Path;
use std::sync::Arc;

use moduo_auth::{Auth, AuthEvent, MemoryStore, SessionStore, SystemClock};
use moduo_config::backend::Backend;
use moduo_supabase::Client;
use moduo_ui::primitives::{root, Overlays, PanelGroupState, TextFieldState, ToastPlace, Toasts};
use moduo_ui::rune::{self, Cx, El, KeyEvent, Tx, Waker};
use moduo_ui::{theme, Token};
use serde_json::Value;

use crate::chrome::{self, Chrome, ChromeHost, ChromeUi, Person};
use crate::gate::{self, Gate, GateHost};
use crate::hotkeys::{self, Action};
use crate::live::feed::{AgentsSeen, LiveTick};
use crate::panels::{self, BarAction, Layouts, PanelsHost};
use crate::prefs::domain::SyncedPrefs;
use crate::runtime::{Inbox, Io};
use crate::session::{self, AccountCheck, DeviceDataRegistry, Session};
use crate::signin::{self, SignIn, SignInHost};
use crate::sync_status::SyncInput;
use crate::tasks::host::TasksRun;
use crate::workspaces::WorkspaceStore;

/// The window title, and the app's name in the Dock.
pub const TITLE: &str = "Moduo";
/// The size the window opens at (the Tauri app's, `tauri.conf.json`).
pub const DEFAULT_SIZE: (f32, f32) = (1280.0, 840.0);
/// Layouts are designed down to this size and no further.
pub const MIN_SIZE: (f32, f32) = moduo_ui::MIN_WINDOW;

/// "Moduo", and where it is when that is the cloud: changes there are real.
pub fn title(backend: Option<&Backend>) -> String {
    title_for(backend, !cfg!(debug_assertions))
}

/// Whether the red "Cloud backend" strip shows: on the cloud, in a debug build only. A release
/// build is always on the cloud, and the strip is a developer's warning.
pub fn shows_cloud_strip(cloud: bool, release: bool) -> bool {
    cloud && !release
}

/// The title for a debug or a `release` build: only a debug build names a cloud backend, so a
/// developer always sees when they're on production data; a person's app just says Moduo.
pub fn title_for(backend: Option<&Backend>, release: bool) -> String {
    match backend {
        Some(b) if b.is_cloud() && !release => format!("{TITLE} · {}", b.label()),
        _ => TITLE.to_owned(),
    }
}

/// The backend connection: one auth, one client, the device's workspace memory.
pub struct Conn {
    pub auth: Arc<Auth>,
    /// The backend's URL and publishable key (Realtime joins with them).
    pub url: String,
    pub key: String,
    pub client: Client,
    pub store: Arc<WorkspaceStore>,
}

impl Conn {
    pub fn new(url: &str, key: &str, sessions: Arc<dyn SessionStore>, data_dir: &Path) -> Self {
        let auth = Arc::new(Auth::new(url, key, sessions, Arc::new(SystemClock)));
        Self::with_auth(auth, url, key, data_dir)
    }

    pub fn with_auth(auth: Arc<Auth>, url: &str, key: &str, data_dir: &Path) -> Self {
        Self {
            client: Client::new(url, key, auth.clone()),
            auth,
            url: url.to_string(),
            key: key.to_string(),
            store: Arc::new(WorkspaceStore::new(data_dir.to_path_buf())),
        }
    }
}

/// What the session's watchers hand back.
pub enum SessionMsg {
    /// The first profile read found no account (deleted elsewhere): the device is already clear.
    AccountGone,
    /// The server ended the session (a refused refresh token).
    Forced,
    /// A new access token (open Tasks channels take it).
    Refreshed(String),
    TimeRegion(Option<Value>),
}

/// Signed in: the session and the workspace step.
pub struct Signed {
    pub session: Arc<Session>,
    pub gate: Gate,
    inbox: Inbox<SessionMsg>,
    /// The latest access token, for the Tasks stores' channels.
    pub token: Option<String>,
}

impl Signed {
    /// A signed-in screen with no watchers (snapshots).
    pub fn scene(session: Arc<Session>, gate: Gate) -> Self {
        Self {
            session,
            gate,
            inbox: Inbox::default(),
            token: None,
        }
    }
}

pub struct AppState {
    pub io: Io,
    /// Shown above everything on the cloud backend.
    pub cloud: bool,
    conn: Option<Conn>,
    pub data: DeviceDataRegistry,
    pub layouts: Layouts,
    pub synced: SyncedPrefs,
    /// The Tasks store's sync state, for Live's Offline capsule.
    pub sync: SyncInput,
    /// The Agents card's opened reports, per person (`live::feed`).
    pub agents_seen: AgentsSeen,
    /// What Live last drew of its clock.
    pub live_tick: LiveTick,
    pub toasts: Toasts<AppState>,
    pub now: f64,
    /// The first poll starts sign-in (scenes set it so nothing reaches the network).
    pub started: bool,
    pub signin: SignIn,
    pub signed: Option<Box<Signed>>,
    pub ui: ChromeUi,
    spare: TextFieldState,
    /// Bottom-bar presses, as they came (tests read them).
    pub bar_requests: Vec<BarAction>,
    /// The Tasks machinery (`tasks::host`).
    pub tasks: TasksRun,
    /// The update checks and what they found (ND-6).
    pub updates: crate::updates::Updates,
}

impl AppState {
    /// A window with `conn` behind it (none: a bare window that never signs in).
    pub fn new(io: Io, conn: Option<Conn>, data_dir: Option<&Path>, cloud: bool) -> Self {
        Self {
            io,
            cloud,
            conn,
            data: DeviceDataRegistry::default(),
            layouts: data_dir.map_or_else(Layouts::in_memory, Layouts::new),
            synced: data_dir.map_or_else(SyncedPrefs::in_memory, SyncedPrefs::load),
            sync: SyncInput::default(),
            agents_seen: AgentsSeen::new(data_dir),
            live_tick: LiveTick::default(),
            toasts: Toasts::default(),
            now: 0.0,
            started: false,
            signin: SignIn::idle(signin::Screen::Restoring),
            signed: None,
            ui: ChromeUi::default(),
            spare: TextFieldState::default(),
            bar_requests: Vec::new(),
            tasks: TasksRun::new(data_dir),
            updates: crate::updates::Updates::default(),
        }
    }

    /// A test window against `url` (a fake server), its session kept in `sessions`.
    pub fn for_test(url: &str, sessions: Arc<dyn SessionStore>, data_dir: &Path) -> Self {
        let conn = Conn::new(url, "anon", sessions, data_dir);
        Self::new(Io::new(), Some(conn), Some(data_dir), false)
    }

    /// A window with nothing behind it.
    pub fn bare() -> Self {
        Self::new(Io::new(), None, None, false)
    }

    pub fn conn(&self) -> Option<&Conn> {
        self.conn.as_ref()
    }

    /// Who is signed in and shown.
    pub fn user_id(&self) -> Option<&str> {
        self.signed.as_ref().map(|s| s.session.user_id.as_str())
    }

    pub fn gate_ref(&self) -> Option<&Gate> {
        self.signed.as_ref().map(|s| &s.gate)
    }

    pub fn chrome_ref(&self) -> Option<&Chrome> {
        self.gate_ref().and_then(Gate::chrome)
    }

    /// The sign-in screen, afresh (its restore finds nobody once the session has ended).
    fn show_sign_in(&mut self) {
        self.signed = None;
        self.ui = ChromeUi::default();
        self.sync = SyncInput::default();
        self.synced.signed_out();
        // What the person changed reaches the disk now, not 300 ms later.
        crate::prefs::writer::flush_soon();
        self.signin = match &self.conn {
            Some(c) => SignIn::new(c.auth.clone(), &self.io),
            None => SignIn::idle(signin::Screen::Email),
        };
    }

    /// Signed in: the workspace step opens, the preferences reconcile, and the session is
    /// watched for a forced sign-out or a deleted account.
    fn open_session(&mut self, signed_in: moduo_auth::Session) {
        let Some(conn) = &self.conn else { return };
        let user = signed_in.user.id.clone();
        self.synced.signed_in(&self.io, &user, conn.client.clone());
        let session = Arc::new(Session {
            auth: conn.auth.clone(),
            client: conn.client.clone(),
            store: conn.store.clone(),
            data: self.data.clone(),
            user_id: user.clone(),
        });
        let person = Person {
            id: user,
            name: None,
            email: signed_in.user.email.clone(),
        };
        let gate = Gate::new(conn.client.clone(), person, conn.store.clone(), &self.io);
        let inbox = Inbox::default();
        self.io.send_to(
            &inbox,
            crate::time_region::read(conn.client.clone()),
            SessionMsg::TimeRegion,
        );
        watch(&self.io, &inbox, &session);
        self.ui = ChromeUi::default();
        self.signed = Some(Box::new(Signed {
            session,
            gate,
            inbox,
            token: Some(signed_in.access_token.clone()),
        }));
    }

    /// Log out: the sign-in screen first; the session ends behind it (offline too).
    pub fn log_out(&mut self) {
        let Some(signed) = self.signed.take() else {
            return;
        };
        let ended = signed.session.auth.end_local();
        self.show_sign_in();
        let s = signed.session.clone();
        // The Tasks stores stop without persisting before the device copy goes.
        let stop = self.tasks.stop(&s.user_id);
        let engine = self.tasks.engine().cloned();
        self.io.detach(async move {
            stop.await;
            session::finish_log_out(&s, ended).await;
            if let Some(e) = engine {
                e.forget_outboxes(&s.user_id);
            }
        });
    }

    /// A sign-out without Log out (forced, or the account is gone), only while that person is
    /// still on screen (never a newer session's).
    fn back_to_sign_in(&mut self, s: &Arc<Session>) -> bool {
        if self.user_id() != Some(s.user_id.as_str()) {
            return false;
        }
        // Ended on this device with the screen, so the sign-in screen's restore finds nobody.
        if session::is_current(s) {
            s.auth.end_local();
        }
        self.show_sign_in();
        true
    }

    fn take_session_msgs(&mut self) -> bool {
        let Some(signed) = &mut self.signed else {
            return false;
        };
        let msgs = signed.inbox.drain();
        let changed = !msgs.is_empty();
        let s = signed.session.clone();
        for msg in msgs {
            match msg {
                SessionMsg::AccountGone => {
                    self.back_to_sign_in(&s);
                }
                SessionMsg::Forced => {
                    self.back_to_sign_in(&s);
                    // What waits to sync stays; the rest of the device copy goes.
                    let s = s.clone();
                    let stop = self.tasks.stop(&s.user_id);
                    let engine = self.tasks.engine().cloned();
                    self.io.detach(async move {
                        stop.await;
                        session::forced_sign_out(&s, || {});
                        if let Some(e) = engine {
                            e.forget_outboxes(&s.user_id);
                        }
                    });
                }
                SessionMsg::Refreshed(token) => {
                    if let Some(e) = self.tasks.engine() {
                        e.token_refreshed(&token);
                    }
                    if let Some(signed) = &mut self.signed {
                        signed.token = Some(token);
                    }
                }
                SessionMsg::TimeRegion(Some(row)) => {
                    crate::time_region::apply(&row);
                }
                SessionMsg::TimeRegion(None) => {}
            }
        }
        changed
    }

    /// The open module's panel group, seeded from its remembered widths when the module changes.
    fn seed_panels(&mut self) {
        let active = self.chrome_ref().and_then(|c| c.active);
        if active != self.ui.panels_for {
            self.ui.panels_for = active;
            self.ui.panels = match active {
                Some(m) => panels::group_state(m, &self.layouts.get(m)),
                None => PanelGroupState::default(),
            };
        }
    }
}

/// Watches a session from tokio: its account (a deleted one signs out) and its auth events (a
/// forced sign-out, a refreshed token). Both stop when the session's inbox has gone.
fn watch(io: &Io, inbox: &Inbox<SessionMsg>, s: &Arc<Session>) {
    let post = io.poster(inbox);
    let mut events = s.auth.subscribe();
    let check = s.clone();
    let gone = post.clone();
    io.detach(async move {
        if session::check_account(&check).await == AccountCheck::Gone {
            gone.post(SessionMsg::AccountGone);
        }
    });
    let (user, auth) = (s.user_id.clone(), s.auth.clone());
    io.detach(async move {
        use tokio::sync::broadcast::error::RecvError;
        loop {
            match events.recv().await {
                Ok(AuthEvent::SignedOut { forced: true }) => {
                    post.post(SessionMsg::Forced);
                    return;
                }
                Ok(AuthEvent::SignedOut { forced: false }) => return,
                Ok(AuthEvent::SignedIn(n)) if n.user.id != user => return,
                Ok(AuthEvent::Refreshed(n)) => {
                    if !post.post(SessionMsg::Refreshed(n.access_token)) {
                        return;
                    }
                }
                // A lagging receiver reads the session again: gone means it was ended.
                Err(RecvError::Lagged(_)) if auth.session().is_none() => {
                    post.post(SessionMsg::Forced);
                    return;
                }
                Ok(_) | Err(RecvError::Lagged(_)) => {}
                Err(_) => return,
            }
        }
    });
}

/// `AppSpec::setup`: the waker results use to wake the window.
pub fn setup(s: &mut AppState, waker: Waker) {
    s.io.set_waker(waker);
}

/// The window closes or the app quits: device files still waiting are written now.
pub fn on_quit(_: &mut AppState, _: &mut Tx) {
    crate::prefs::writer::flush();
}

/// The app quits normally: as [`on_quit`], and this run is no crash (ND-2).
pub fn on_app_quit(s: &mut AppState, tx: &mut Tx) {
    on_quit(s, tx);
    crate::health::quit();
}

/// `AppSpec::poll`: drains every inbox; true when something changed.
pub fn poll(s: &mut AppState, now: f64, tx: &mut Tx) -> bool {
    s.now = now;
    let mut changed = false;
    if !s.started {
        s.started = true;
        crate::perf::first_frame();
        if let Some(c) = &s.conn {
            s.signin = SignIn::new(c.auth.clone(), &s.io);
            changed = true;
        }
    }
    let io = s.io.clone();
    changed |= s.signin.poll(now, &io, tx);
    if let Some(session) = s.signin.signed_in.take() {
        s.open_session(session);
        changed = true;
    }
    if s.synced.poll() {
        crate::tasks::host::prefs_changed(s);
        changed = true;
    }
    if let Some(signed) = &mut s.signed {
        changed |= signed.gate.poll(&io);
        if signed.gate.signed_out {
            s.log_out();
            changed = true;
        }
    }
    changed |= s.take_session_msgs();
    s.seed_panels();
    changed |= crate::tasks::host::poll(s, tx);
    changed |= crate::live::feed::tick(s, now, tx);
    changed |= crate::updates::poll(s);
    changed |= s.toasts.poll(now, tx);
    s.io.rethrow();
    changed
}

/// `AppSpec::on_key`: the window-wide shortcuts, for keys nothing focused took.
pub fn on_key(s: &mut AppState, ev: &KeyEvent, tx: &mut Tx) -> bool {
    let Some(binding) = hotkeys::global(ev, tx.text_focused()) else {
        return false;
    };
    let Some(chrome) = s.signed.as_mut().and_then(|g| g.gate.chrome_mut()) else {
        return false;
    };
    match binding.action {
        Action::Module(n) => chrome.open_nth(n),
        Action::WorkspaceSwitcher => {
            s.ui.switcher.open();
            true
        }
        Action::Notifications => {
            s.ui.bell_open = !s.ui.bell_open;
            true
        }
        // Help is a submenu of your menu (LC-3): `?` opens that menu.
        Action::Help => {
            s.ui.avatar.open();
            true
        }
        Action::Palette => bar(s, BarAction::Search, Some(tx)),
        Action::Capture => bar(s, BarAction::Compose, Some(tx)),
        Action::NewItem => bar(s, BarAction::Create, Some(tx)),
        // Notes and Settings are not native yet; Panel bindings live on the right panel.
        Action::NewNote | Action::Settings | Action::PanelBack | Action::PanelView(_) => false,
    }
}

fn bar(s: &mut AppState, action: BarAction, tx: Option<&mut Tx>) -> bool {
    s.bar_requests.push(action);
    crate::tasks::host::bar(s, action, tx);
    true
}

/// The window's view: sign-in, or the workspace step and the chrome, under the cloud strip.
pub fn view(s: &AppState, cx: &mut Cx<AppState>) -> El {
    let mut ov = Overlays::new(cx);
    let body = match &s.signed {
        None => signin::view::<AppState>(&s.signin),
        Some(signed) => gate::view::<AppState>(&signed.gate, |c| {
            let live = crate::live::feed::live_of(s);
            chrome::view::<AppState>(c, &s.ui, &live, &s.layouts, &mut ov)
        }),
    };
    let strip = s.cloud.then(|| {
        rune::el()
            .key("cloud-strip")
            .w_full()
            .px(theme::px(Token::PadX))
            .py(theme::px(Token::PadYSm))
            .fill(theme::c(Token::Destructive))
            .child(
                signin::labelled(
                    "cloud-strip-text",
                    "Cloud backend: every change here is a real change to production data.",
                    Token::TextXs,
                    Token::DestructiveForeground,
                )
                .wrap(),
            )
    });
    // Just above the bottom bar's centre where it shows; under a Live card opened into their spot.
    let bar = s.chrome_ref().is_some_and(|c| c.active_row().is_some());
    let place = if bar {
        ToastPlace::AboveBar {
            under_surface: s.ui.live_open.is_some(),
        }
    } else {
        ToastPlace::Edge
    };
    ov.toasts_at(&s.toasts, |s| &mut s.toasts, place);
    let page = rune::col()
        .w_full()
        .h_full()
        .fill(theme::c(Token::Background))
        .children(strip)
        .children(crate::app_location::download_strip(s))
        .child(rune::el().w_full().grow(1.0).min_h(0.0).child(body));
    crate::app_location::move_dialog(s, &mut ov);
    root(page, ov)
}

impl SignInHost for AppState {
    fn signin(&mut self) -> &mut SignIn {
        &mut self.signin
    }
    fn io(&self) -> Io {
        self.io.clone()
    }
}

impl GateHost for AppState {
    fn gate(&mut self) -> Option<&mut Gate> {
        self.signed.as_mut().map(|s| &mut s.gate)
    }
    fn gate_name(&mut self) -> &mut TextFieldState {
        match &mut self.signed {
            Some(signed) => &mut signed.gate.name,
            None => &mut self.spare,
        }
    }
    fn io(&self) -> Io {
        self.io.clone()
    }
}

impl PanelsHost for AppState {
    fn layouts(&mut self) -> &mut Layouts {
        &mut self.layouts
    }
    fn panel_group(&mut self) -> &mut PanelGroupState {
        &mut self.ui.panels
    }
    fn bar(&mut self, action: BarAction, tx: &mut Tx) {
        bar(self, action, Some(tx));
    }
}

impl ChromeHost for AppState {
    fn chrome(&mut self) -> Option<&mut Chrome> {
        self.signed.as_mut().and_then(|s| s.gate.chrome_mut())
    }
    fn ui(&mut self) -> &mut ChromeUi {
        &mut self.ui
    }
    fn waiting(&self) -> usize {
        self.user_id().map_or(0, |u| self.data.waiting(u))
    }
    fn log_out(&mut self) {
        AppState::log_out(self);
    }
    fn retry_sync(&mut self) {
        crate::tasks::host::retry_sync(self);
    }
    fn open_live_task(&mut self, task_id: &str, seen: Option<String>, _tx: &mut Tx) {
        if let (Some(user), Some(key)) = (self.user_id().map(str::to_string), seen) {
            self.agents_seen.mark(&user, key);
        }
        if let Some(c) = self.chrome() {
            c.active = Some("tasks");
        }
        crate::tasks::host::open_entity(self, crate::tasks::open::OpenEntity::task(task_id));
    }
    fn open_focus(&mut self, _tx: &mut Tx) {
        if let Some(c) = self.chrome() {
            c.active = Some("tasks");
        }
        crate::tasks::host::open_place(self, "focus");
    }
}

/// A connection that reaches nothing (scenes): its requests fail as offline.
pub fn offline_conn() -> Conn {
    let dir = std::env::temp_dir().join("moduo-scenes");
    Conn::new(
        "http://127.0.0.1:9",
        "anon",
        Arc::new(MemoryStore::default()),
        &dir,
    )
}
