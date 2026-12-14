//! What follows sign-in (`app-gate.tsx`, `onboarding-page.tsx`): the workspaces load, the last one
//! opens (else the first), and a person with none names their first ("Set up your workspace").
//! Create runs only while the list is still empty and is guarded against a second press. A build
//! the server holds read-only shows "Update Moduo" above every stage; saves are refused.

use std::sync::Arc;

use moduo_supabase::Client;
use moduo_ui::primitives::{Button, ButtonSize, Eyebrow, Label, TextField, TextFieldState};
use moduo_ui::rune::{self, El};
use moduo_ui::text::{self, Family};
use moduo_ui::{sp, theme, IconSize, Token};

use crate::chrome::{Chrome, Person};
use crate::runtime::{Inbox, Io};
use crate::signin::{error_box, labelled, page, CANNOT_REACH_MESSAGE};
use crate::workspaces::{create_first, load, WorkspaceState, WorkspaceStore};

/// "Loading workspace..." (specs/native-foundation.md, States).
pub const LOADING: &str = "Loading workspace...";

pub enum Stage {
    Loading,
    Onboarding,
    Failed(String),
    Ready(Box<Chrome>),
}

/// What tokio hands back.
pub enum GateMsg {
    Loaded {
        min: Option<String>,
        result: Result<WorkspaceState, moduo_supabase::Error>,
    },
    Created(Result<bool, moduo_supabase::Error>),
}

pub struct Gate {
    client: Option<Client>,
    person: Person,
    store: Option<Arc<WorkspaceStore>>,
    inbox: Inbox<GateMsg>,
    pub stage: Stage,
    pub name: TextFieldState,
    pub busy: bool,
    pub error: Option<String>,
    /// The oldest build that may save, when the server says.
    pub minimum: Option<String>,
    /// Shows "Update Moduo" without a server saying so (the snapshot scene).
    pub read_only_scene: bool,
    /// The session ended while loading: the window goes back to sign-in.
    pub signed_out: bool,
}

fn message(e: &moduo_supabase::Error) -> String {
    if e.is_network() {
        CANNOT_REACH_MESSAGE.into()
    } else {
        e.to_string()
    }
}

impl Gate {
    /// Loads the person's workspaces.
    pub fn new(client: Client, person: Person, store: Arc<WorkspaceStore>, io: &Io) -> Self {
        let mut gate = Self::idle(person, Stage::Loading);
        gate.client = Some(client);
        gate.store = Some(store);
        gate.reload(io);
        gate
    }

    /// A stage with no backend behind it (snapshots).
    pub fn idle(person: Person, stage: Stage) -> Self {
        Self {
            client: None,
            person,
            store: None,
            inbox: Inbox::default(),
            stage,
            name: TextFieldState::new("My workspace"),
            busy: false,
            error: None,
            minimum: None,
            read_only_scene: false,
            signed_out: false,
        }
    }

    /// Whose workspaces these are.
    pub fn user_id(&self) -> &str {
        &self.person.id
    }

    /// The chrome, once a workspace is open.
    pub fn chrome(&self) -> Option<&Chrome> {
        match &self.stage {
            Stage::Ready(c) => Some(c),
            _ => None,
        }
    }

    pub fn chrome_mut(&mut self) -> Option<&mut Chrome> {
        match &mut self.stage {
            Stage::Ready(c) => Some(c),
            _ => None,
        }
    }

    /// The server holds this build read-only: saves are refused.
    pub fn read_only(&self) -> bool {
        self.read_only_scene || self.client.as_ref().is_some_and(Client::read_only)
    }

    fn reload(&mut self, io: &Io) {
        let (Some(client), Some(store)) = (self.client.clone(), self.store.clone()) else {
            return;
        };
        let user = self.person.id.clone();
        io.send_to(
            &self.inbox,
            async move {
                // The oldest build that may save, read at boot (an unreadable one holds nobody back).
                let min = crate::session::read_min_build(&client).await;
                (min, load(&client, &user, &store).await)
            },
            |(min, result)| GateMsg::Loaded { min, result },
        );
    }

    /// Try again, after a failed load.
    pub fn retry(&mut self, io: &Io) {
        self.stage = Stage::Loading;
        self.reload(io);
    }

    /// Continue on "Set up your workspace": creates the first one (once).
    pub fn create(&mut self, io: &Io) {
        if self.busy || !matches!(self.stage, Stage::Onboarding) {
            return;
        }
        let Some(client) = self.client.clone() else {
            return;
        };
        self.busy = true;
        self.error = None;
        let (user, name) = (self.person.id.clone(), self.name.value().to_string());
        io.send_to(
            &self.inbox,
            async move { create_first(&client, &user, &name).await },
            GateMsg::Created,
        );
    }

    /// Drains what tokio sent; true when something changed.
    pub fn poll(&mut self, io: &Io) -> bool {
        let msgs = self.inbox.drain();
        let changed = !msgs.is_empty();
        for msg in msgs {
            match msg {
                GateMsg::Loaded { min, result } => {
                    if min.is_some() {
                        self.minimum = min;
                    }
                    self.stage = match result {
                        Ok(state) if state.selected.is_some() => {
                            let read_only = self.read_only();
                            Stage::Ready(Box::new(Chrome::new(
                                state,
                                self.person.clone(),
                                self.store.clone(),
                                read_only,
                            )))
                        }
                        Ok(_) => {
                            self.name.focus();
                            Stage::Onboarding
                        }
                        Err(moduo_supabase::Error::SignedOut) => {
                            self.signed_out = true;
                            Stage::Failed("Signed out.".into())
                        }
                        Err(e) => Stage::Failed(message(&e)),
                    };
                }
                GateMsg::Created(result) => {
                    self.busy = false;
                    match result {
                        Ok(_) => self.reload(io),
                        Err(e) => self.error = Some(message(&e)),
                    }
                }
            }
        }
        changed
    }
}

/// "Update Moduo" (`min-build-banner.tsx`): this build may not save. It cannot be dismissed,
/// since every save would fail without it. It points at the web page: the native updater (ND-6)
/// fetches new builds by itself, but not for a build that can't update itself (a local build,
/// one run from the disk image, a folder the person can't write).
pub fn update_line(minimum: Option<&str>) -> String {
    let version = moduo_supabase::BUILD_VERSION;
    let newer = minimum
        .map(|m| format!(" ({m} or newer can)"))
        .unwrap_or_default();
    format!(
        "Update Moduo. This version ({version}) can't save changes any more{newer}. You can still read everything. Download the latest version from moduo.app."
    )
}

fn update_strip(minimum: Option<&str>) -> El {
    rune::el()
        .w_full()
        .px(sp(5.0))
        .py(sp(2.0))
        .border_sides([0.0, 0.0, 1.0, 0.0], theme::c_alpha(Token::Warning, 30.0))
        .fill(theme::c_alpha(Token::Warning, 15.0))
        .child(
            labelled(
                "update-strip",
                update_line(minimum),
                Token::TextXs,
                Token::Warning,
            )
            .wrap(),
        )
}

/// What the gate view needs from the window state.
pub trait GateHost: 'static {
    fn gate(&mut self) -> Option<&mut Gate>;
    /// The name field, or a spare one while there is no gate (a lens always finds a field).
    fn gate_name(&mut self) -> &mut TextFieldState;
    fn io(&self) -> Io;
}

fn on_gate<S: GateHost>(f: impl Fn(&mut Gate, &Io) + 'static) -> impl Fn(&mut S) + 'static {
    move |s: &mut S| {
        let io = GateHost::io(s);
        if let Some(g) = s.gate() {
            f(g, &io);
        }
    }
}

/// The gate's screen. `ready` draws the chrome once a workspace is open.
pub fn view<S: GateHost>(g: &Gate, ready: impl FnOnce(&Chrome) -> El) -> El {
    // "Update Moduo" stays above every stage: onboarding's create fails read-only too.
    let strip = g.read_only().then(|| update_strip(g.minimum.as_deref()));
    let body = match &g.stage {
        Stage::Loading => page(labelled(
            "workspace-loading",
            LOADING,
            Token::TextSm,
            Token::MutedForeground,
        )),
        Stage::Failed(m) => page(
            rune::col()
                .items_center()
                .gap(sp(3.0))
                .child(labelled(
                    "workspace-error",
                    m.clone(),
                    Token::TextSm,
                    Token::MutedForeground,
                ))
                .child(
                    Button::new("Try again")
                        .key("workspace-retry")
                        .on_press(on_gate::<S>(|g, io| g.retry(io)))
                        .build(),
                ),
        ),
        Stage::Ready(chrome) => ready(chrome),
        Stage::Onboarding => page(onboarding::<S>(g)),
    };
    rune::col()
        .w_full()
        .h_full()
        .children(strip)
        .child(rune::el().w_full().grow(1.0).min_h(0.0).child(body))
}

fn onboarding<S: GateHost>(g: &Gate) -> El {
    let busy = g.busy;
    let heading = rune::col()
        .w_full()
        .items_center()
        .mb(sp(3.0))
        .child(
            rune::el()
                .mb(sp(6.0))
                .child(moduo_ui::mark::ModuoMark::new(IconSize::Lg).build()),
        )
        .child(Eyebrow::new("Welcome to Moduo").build())
        .child(
            text::styled(
                "Set up your workspace",
                text::font(Family::Display, Token::Text3xl, Token::FontWeightSemibold),
                Token::Foreground,
            )
            .key("onboarding-title")
            .label("Set up your workspace")
            .mt(sp(2.0)),
        )
        .child(
            rune::el().mt(sp(2.0)).max_w(sp(80.0)).child(
                text::styled(
                    "A workspace holds your tasks, notes, calendar and contacts. You can rename it any time.",
                    text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
                    Token::MutedForeground,
                )
                .wrap()
                .w_full()
                .align(rune::Align::Center),
            ),
        );
    let mut card = rune::col()
        .key("onboarding")
        .w_full()
        .max_w(sp(120.0))
        .px(sp(7.0))
        .py(sp(8.0))
        .radius(theme::px(Token::RadiusXl))
        .border(1.0, theme::c(Token::Border))
        .fill(theme::c(Token::Card))
        .gap(sp(4.0))
        .child(heading)
        .child(
            Label::new("Workspace name")
                .for_control("workspace-name")
                .build(),
        )
        .child(
            TextField::new("workspace-name", &g.name, |s: &mut S| s.gate_name())
                .placeholder("My workspace")
                .on_change(|s: &mut S, _| {
                    if let Some(g) = s.gate() {
                        g.error = None;
                    }
                })
                .on_submit(|s: &mut S, _| on_gate::<S>(|g, io| g.create(io))(s))
                .build(),
        )
        .child(
            Button::new(if busy {
                "Creating workspace…"
            } else {
                "Continue"
            })
            .key("onboarding-continue")
            .size(ButtonSize::Lg)
            .loading(busy)
            .on_press(on_gate::<S>(|g, io| g.create(io)))
            .build()
            .w_full(),
        );
    if let Some(m) = &g.error {
        card = card.child(error_box("onboarding-error", m));
    }
    card
}
