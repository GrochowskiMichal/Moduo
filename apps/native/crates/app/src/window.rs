//! The main window: what it is called, how big it opens and how small it gets.

use std::sync::Arc;

use moduo_auth::{Auth, AuthEvent, KeychainStore, SystemClock};

use moduo_supabase::Client;

use crate::chrome::Person;
use crate::gate::{GateSignedOut, WorkspaceGate};
use crate::session::{self, AccountCheck, DeviceDataRegistry, Session};
use crate::signin::{SignIn, SignedIn};
use crate::workspaces::WorkspaceStore;
use crate::CurrentBackend;
use moduo_ui::gpui::{
    self, div, prelude::*, px, size, AnyWindowHandle, App, Bounds, Context, Entity, Pixels, Size,
    Subscription, TitlebarOptions, Window, WindowBounds, WindowOptions,
};
use moduo_ui::theme;
use moduo_ui::tokens::Token;

/// The window title, and the app's name in the Dock.
pub const TITLE: &str = "Moduo";

/// The size the window opens at (the Tauri app's, `tauri.conf.json`).
pub fn default_size() -> Size<Pixels> {
    size(px(1280.), px(840.)) // design-literal: the window size, as the Tauri app's (tauri.conf.json)
}

/// Layouts are designed down to this size and no further.
pub fn min_size() -> Size<Pixels> {
    size(px(1024.), px(700.)) // design-literal: the smallest window layouts are designed for
}

/// "Moduo", and where it is when that is the cloud: changes there are real.
fn title(cx: &App) -> String {
    match cx.try_global::<CurrentBackend>() {
        Some(CurrentBackend(backend)) if backend.is_cloud() => {
            format!("{TITLE} · {}", backend.label())
        }
        _ => TITLE.to_owned(),
    }
}

/// A native title bar, centred, and hidden until the first frame is drawn.
pub fn main_window_options(cx: &App) -> WindowOptions {
    WindowOptions {
        window_bounds: Some(WindowBounds::Windowed(Bounds::centered(
            None,
            default_size(),
            cx,
        ))),
        window_min_size: Some(min_size()),
        titlebar: Some(TitlebarOptions {
            title: Some(title(cx).into()),
            ..Default::default()
        }),
        show: false,
        ..Default::default()
    }
}

/// Opens the main window. It shows itself once it has drawn.
pub fn open_main_window(cx: &mut App) -> gpui::Result<AnyWindowHandle> {
    let options = main_window_options(cx);
    let (window, _) = moduo_ui::open_window(options, cx, |window, cx| {
        cx.new(|cx| {
            let mut shell = Shell {
                shown: false,
                signin: None,
                gate: None,
                _sub: None,
                _gate_sub: None,
            };
            shell.start(window, cx);
            shell
        })
    })?;
    Ok(window)
}

/// The app: sign-in, then the workspace step (the shell itself grows from NF-29 on).
struct Shell {
    shown: bool,
    signin: Option<Entity<SignIn>>,
    gate: Option<Entity<WorkspaceGate>>,
    _sub: Option<Subscription>,
    _gate_sub: Option<Subscription>,
}

impl Shell {
    /// Sign-in against this run's backend, with the session in this build's Keychain item. Nothing
    /// when there is no backend or no network runtime (a bare window, as in the window test).
    fn start(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(backend) = cx.try_global::<CurrentBackend>().map(|b| b.0.clone()) else {
            return;
        };
        if !cx.has_global::<crate::runtime::Io>() {
            return;
        }
        // An agent's local login keeps its session in memory: the person's Keychain item stays.
        let agent = crate::agent_login::from_env(backend.is_cloud());
        let store: Arc<dyn moduo_auth::SessionStore> = match agent {
            Some(_) => Arc::new(moduo_auth::MemoryStore::default()),
            None => Arc::new(KeychainStore::for_this_build()),
        };
        let mut auth = Auth::new(
            &backend.url,
            &backend.publishable_key,
            store,
            Arc::new(SystemClock),
        );
        if let Some((email, password)) = &agent {
            auth = auth.with_password_login(email, password);
        }
        let auth = Arc::new(auth);
        let client = Client::new(&backend.url, &backend.publishable_key, auth.clone());
        // The Tasks stores read and listen through the same session (NT-14).
        cx.set_global(crate::tasks_frame::TasksConnection {
            client: client.clone(),
            auth: auth.clone(),
            url: backend.url.clone(),
            publishable_key: backend.publishable_key.clone(),
        });
        // Without a data folder nothing is remembered (never a shared temp folder).
        let Some(data_dir) = moduo_config::identity::current_data_dir() else {
            return;
        };
        let store = Arc::new(WorkspaceStore::new(data_dir));
        self.show_sign_in(auth, client, store, window, cx);
        // A parity capture (NV-3) plays its scene once the Tasks frame is open.
        let shell = cx.weak_entity();
        crate::parity::drive(
            move |cx| {
                let shell = shell.upgrade()?;
                let gate = shell.read(cx).gate.clone()?;
                let chrome = gate.read(cx).chrome()?.clone();
                let frame = chrome.read(cx).tasks_frame().cloned();
                frame
            },
            window,
            cx,
        );
    }

    /// Sign-in, then the workspace step once it says who is signed in. Log out comes back here.
    fn show_sign_in(
        &mut self,
        auth: Arc<Auth>,
        client: Client,
        store: Arc<WorkspaceStore>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let signin = cx.new(|cx| SignIn::new(auth.clone(), window, cx));
        self.gate = None;
        self._gate_sub = None;
        self._sub = Some(cx.subscribe_in(
            &signin,
            window,
            move |shell, _, e: &SignedIn, window, cx| {
                // A parity capture never syncs preferences: one scene's folds never reach the next.
                if !crate::parity::active(cx) {
                    crate::prefs_domain::SyncedPrefs::signed_in(cx, &e.0.user.id, client.clone());
                }
                crate::time_region::load(client.clone(), cx);
                let person = Person {
                    id: e.0.user.id.clone(),
                    name: None,
                    email: e.0.user.email.clone(),
                };
                let (client2, store2) = (client.clone(), store.clone());
                let gate = cx.new(|cx| WorkspaceGate::new(client2, person, store2, window, cx));
                let session = Arc::new(Session {
                    auth: auth.clone(),
                    client: client.clone(),
                    store: store.clone(),
                    data: cx
                        .try_global::<DeviceDataRegistry>()
                        .cloned()
                        .unwrap_or_default(),
                    user_id: e.0.user.id.clone(),
                });
                let (auth, client, store) = (auth.clone(), client.clone(), store.clone());
                let s = session.clone();
                shell._gate_sub = Some(cx.subscribe_in(
                    &gate,
                    window,
                    move |shell, _, _: &GateSignedOut, window, cx| {
                        crate::prefs_domain::SyncedPrefs::signed_out(cx);
                        // The sign-in screen first; the session ends behind it (offline too).
                        shell.show_sign_in(auth.clone(), client.clone(), store.clone(), window, cx);
                        cx.notify();
                        let s = s.clone();
                        // The stores stop without writing; what they hold waits for the wipe.
                        let engine = crate::tasks_engine::engine(cx);
                        let stopped = engine.as_ref().map(|e| e.sign_out(&s.user_id));
                        crate::runtime::spawn_io(cx, async move {
                            if let Some(stopped) = stopped {
                                let _ = stopped.await;
                            }
                            session::log_out(&s, || {}).await;
                            if let Some(e) = engine {
                                e.forget_outboxes(&s.user_id);
                            }
                        })
                        .detach();
                    },
                ));
                shell.watch_session(session, window, cx);
                shell.gate = Some(gate);
                cx.notify();
            },
        ));
        self.signin = Some(signin);
    }
}

impl Shell {
    /// While signed in: a forced sign-out (a refused refresh token) and a deleted account (found by
    /// the first profile read) both go back to sign-in; a forced one keeps what waits to sync.
    fn watch_session(&mut self, s: Arc<Session>, window: &mut Window, cx: &mut Context<Self>) {
        let mut events = s.auth.subscribe();
        let user = s.user_id.clone();
        let check = s.clone();
        let engine = crate::tasks_engine::engine(cx);
        let account = crate::runtime::spawn_io(cx, async move {
            // A deleted account: the stores stop without writing before the device is cleared.
            let (stopper, who) = (engine.clone(), check.user_id.clone());
            let gone = session::check_account_with(&check, || async move {
                if let Some(e) = stopper {
                    let _ = e.sign_out(&who).await;
                }
            })
            .await;
            if gone == AccountCheck::Gone {
                if let Some(e) = engine {
                    e.forget_outboxes(&check.user_id);
                }
            }
            gone
        });
        cx.spawn_in(window, async move |this, cx| {
            if account.await == AccountCheck::Gone {
                let _ = this.update_in(cx, |shell, window, cx| {
                    shell.back_to_sign_in(&s, window, cx)
                });
                return;
            }
            loop {
                let next = cx.update(|_, cx| {
                    crate::runtime::spawn_io(cx, async move {
                        let ev = events.recv().await;
                        (ev, events)
                    })
                });
                let Ok(next) = next else { return };
                let (ev, rest) = next.await;
                events = rest;
                match ev {
                    Ok(AuthEvent::SignedOut { forced: true }) => {
                        let _ = this.update_in(cx, |shell, window, cx| {
                            shell.back_to_sign_in(&s, window, cx);
                            end_tasks(s.clone(), cx);
                        });
                        return;
                    }
                    Ok(AuthEvent::SignedOut { forced: false }) => return,
                    Ok(AuthEvent::SignedIn(n)) if n.user.id != user => return,
                    // Open channels get the new token now; later joins carry it.
                    Ok(AuthEvent::Refreshed(n)) => {
                        let _ = cx.update(|_, cx| {
                            if let Some(e) = crate::tasks_engine::engine(cx) {
                                e.token_refreshed(&n.access_token);
                            }
                        });
                    }
                    // A lagging receiver reads the session again: gone means it was ended.
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_))
                        if s.auth.session().is_none() =>
                    {
                        let _ = this.update_in(cx, |shell, window, cx| {
                            shell.back_to_sign_in(&s, window, cx);
                            end_tasks(s.clone(), cx);
                        });
                        return;
                    }
                    Ok(_) | Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {}
                    Err(_) => return,
                }
            }
        })
        .detach();
    }

    /// A sign-out without Log out (forced, or the account is gone): the stores stop without
    /// writing, the device is cleared, then what they published is dropped.
    fn back_to_sign_in(&mut self, s: &Session, window: &mut Window, cx: &mut Context<Self>) {
        // Only while this session's person is still on screen (never a newer session's).
        let shown = self.gate.as_ref().map(|g| g.read(cx).user_id().to_string());
        if shown.as_deref() != Some(s.user_id.as_str()) {
            return;
        }
        // Ended on this device with the screen, so the sign-in screen's restore finds nobody.
        if session::is_current(s) {
            s.auth.end_local();
        }
        self.show_sign_in(
            s.auth.clone(),
            s.client.clone(),
            s.store.clone(),
            window,
            cx,
        );
        cx.notify();
    }
}

/// A forced sign-out: the stores stop without writing, then the device is cleared (keeping what
/// waits), then what they published is dropped.
fn end_tasks(s: Arc<Session>, cx: &mut App) {
    let engine = crate::tasks_engine::engine(cx);
    let stopped = engine.as_ref().map(|e| e.sign_out(&s.user_id));
    crate::runtime::spawn_io(cx, async move {
        if let Some(stopped) = stopped {
            let _ = stopped.await;
        }
        session::forced_sign_out(&s, || {});
        if let Some(e) = engine {
            e.forget_outboxes(&s.user_id);
        }
    })
    .detach();
}

impl Render for Shell {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        if !self.shown {
            // A window shown before it has drawn flashes empty.
            self.shown = true;
            window.on_next_frame(|window, _| window.activate_window());
        }
        let (background, foreground) = moduo_ui::window_colors(cx);
        let cloud = cx
            .try_global::<CurrentBackend>()
            .is_some_and(|b| b.0.is_cloud());
        let (alert, alert_text) = moduo_ui::alert_colors(cx);
        crate::chrome::window_actions(div())
            .size_full()
            .key_context(crate::hotkeys::Scope::Global.context())
            .flex()
            .flex_col()
            .bg(background)
            .text_color(foreground)
            .children(cloud.then(|| {
                div()
                    .w_full()
                    .px(theme::px(cx, Token::PadX))
                    .py(theme::px(cx, Token::PadYSm))
                    .bg(alert)
                    .text_color(alert_text)
                    .text_size(theme::px(cx, Token::TextXs))
                    .child("Cloud backend: every change here is a real change to production data.")
            }))
            .children(match &self.gate {
                Some(gate) => Some(
                    div()
                        .flex_1()
                        .min_h_0()
                        .child(gate.clone())
                        .into_any_element(),
                ),
                None => self
                    .signin
                    .clone()
                    .map(|s| div().flex_1().min_h_0().child(s).into_any_element()),
            })
    }
}
