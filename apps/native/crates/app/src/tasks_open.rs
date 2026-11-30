//! Opening a task: the full page (⏎ on the List's cursor, `task-full-page.tsx`) and the one entry
//! that opens a task or project by id or handle (`moduo:entity:open`, `use-task-deep-link.ts`,
//! NT-55). Search results are its first caller; an in-app link is the next.
//!
//! The traps this file exists for:
//!   - **While a link waits nothing else moves the place**: `PlanInputs::hold_default` is
//!     `!link_settled(..)`, set by the frame on every snapshot.
//!   - **Reveal**: the place snaps to the task's project when the view open doesn't show it, its
//!     group unfolds (`fold_reset_keeping_open`), and the cursor scrolls to the row.
//!   - **A failed handle lookup is not "gone"**: it is asked again in 30 s (`HANDLE_RETRY_MS`)
//!     until the cursor moves; only a followed link says "Deleted task" or "Private item".
//!   - **One detail entity**: while the page shows the details the right pane leaves them out.

use std::rc::Rc;
use std::time::Duration;

use futures::future::LocalBoxFuture;
use futures::FutureExt as _;
use moduo_contracts::model::Task as TaskRow;
use moduo_tasks_core::deep_link::{
    link_settled, reduce, DeepLinkCommand, DeepLinkEvent, DeepLinkPhase, DeepLinkStep,
    DeepLinkWorld, OpenTarget, HANDLE_RETRY_MS,
};
use moduo_tasks_core::search::{handle_link_step, resolve_tasks_deep_link};
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::full_page::{PageIntent, TaskFullPage};
use moduo_ui::gpui::{
    self, div, prelude::*, AnyElement, App, Context, Entity, Global, SharedString, Task,
    WeakEntity, Window,
};
use moduo_ui::primitives::{Button, ButtonVariant};
use moduo_ui::space::sp;

use crate::tasks_frame::{TasksConnection, TasksFrame};

/// What `OpenEntity` names.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EntityKind {
    Task,
    Project,
}

/// The one entry that opens a task or a project by id or handle (`moduo:entity:open`).
#[derive(Clone, Debug, PartialEq, gpui::Action)]
#[action(namespace = moduo, no_json)]
pub struct OpenEntity {
    pub kind: EntityKind,
    pub target: OpenTarget,
}

impl OpenEntity {
    pub fn task(id: impl Into<String>) -> Self {
        Self {
            kind: EntityKind::Task,
            target: OpenTarget::Id(id.into()),
        }
    }

    pub fn handle(handle: impl Into<String>) -> Self {
        Self {
            kind: EntityKind::Task,
            target: OpenTarget::Handle(handle.into()),
        }
    }

    pub fn project(id: impl Into<String>) -> Self {
        Self {
            kind: EntityKind::Project,
            target: OpenTarget::Id(id.into()),
        }
    }
}

/// A followed link that opens nothing says why (`TaskGonePanel`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum LinkNotice {
    /// In Recently deleted: "Deleted task".
    Gone(String),
    /// Nothing you can open: "Private item".
    Private(String),
}

impl LinkNotice {
    pub fn words(&self) -> &'static str {
        match self {
            Self::Gone(_) => "Deleted task",
            Self::Private(_) => "Private item",
        }
    }
}

/// What a link asks the server (the app's connection; tests pass their own).
pub trait LinkServer {
    /// The task a handle names (Err: couldn't ask, so not "gone").
    fn lookup(
        &self,
        ws: &str,
        handle: &str,
        cx: &App,
    ) -> LocalBoxFuture<'static, Result<Option<String>, ()>>;
    /// The id is in Recently deleted.
    fn deleted(
        &self,
        frame: &WeakEntity<TasksFrame>,
        id: &str,
        cx: &App,
    ) -> LocalBoxFuture<'static, bool>;
}

/// The app's server: the handle op on the connection, the trash through the engine.
struct AppServer;

impl LinkServer for AppServer {
    fn lookup(
        &self,
        ws: &str,
        handle: &str,
        cx: &App,
    ) -> LocalBoxFuture<'static, Result<Option<String>, ()>> {
        let Some(conn) = cx.try_global::<TasksConnection>().cloned() else {
            return async { Err(()) }.boxed_local();
        };
        let user = conn.auth.session().map(|s| s.user.id).unwrap_or_default();
        let server = moduo_tasks_commands::ClientServer {
            client: conn.client,
            user_id: user,
            tz: jiff::tz::TimeZone::system(),
        };
        let (ws, handle) = (ws.to_string(), handle.to_string());
        let task = crate::runtime::spawn_io(cx, async move {
            server.resolve_handle(&ws, &handle).await.map_err(|_| ())
        });
        task.boxed_local()
    }

    fn deleted(
        &self,
        frame: &WeakEntity<TasksFrame>,
        id: &str,
        cx: &App,
    ) -> LocalBoxFuture<'static, bool> {
        let rx = crate::tasks_places::ask(frame, cx, |c| {
            async move { c.list_trash().await }.boxed_local()
        });
        let id = id.to_string();
        async move { matches!(rx.await, Ok(Some(t)) if t.tasks.iter().any(|x| x.id == id)) }
            .boxed_local()
    }
}

/// The frame's link and page state.
#[derive(Default)]
pub struct Opener {
    pub(crate) link: moduo_tasks_core::deep_link::DeepLinkState,
    pub(crate) page: Option<Entity<TaskFullPage>>,
    notice: Option<LinkNotice>,
    server: Option<Rc<dyn LinkServer>>,
    retry: Option<Task<()>>,
    pub(crate) welcome: crate::tasks_welcome::WelcomeState,
}

impl Opener {
    /// Nothing inbound waits (the frame's `hold_default` is its opposite).
    pub fn settled(&self) -> bool {
        link_settled(&self.link)
    }

    pub fn page(&self) -> Option<&Entity<TaskFullPage>> {
        self.page.as_ref()
    }

    pub fn welcome(&self) -> &crate::tasks_welcome::WelcomeState {
        &self.welcome
    }

    pub fn notice(&self) -> Option<&LinkNotice> {
        self.notice.as_ref()
    }

    /// Ask this server instead of the app's (tests).
    pub fn set_server(&mut self, server: Rc<dyn LinkServer>) {
        self.server = Some(server);
    }

    fn server(&self) -> Rc<dyn LinkServer> {
        self.server.clone().unwrap_or_else(|| Rc::new(AppServer))
    }
}

/// The frame that `OpenEntity` opens into (the last one made).
struct OpenHost(WeakEntity<TasksFrame>);

impl Global for OpenHost {}

/// The app's handler for `OpenEntity`, wherever it is dispatched.
pub fn init(cx: &mut App) {
    cx.on_action(|a: &OpenEntity, cx: &mut App| {
        if let Some(f) = cx.try_global::<OpenHost>().and_then(|h| h.0.upgrade()) {
            open_entity(&f, a.clone(), cx);
        }
    });
}

/// The frame's List: ⏎ opens the page. Called once from the frame.
pub(crate) fn wire(list: &Entity<moduo_tasks_ui::list::TaskList>, cx: &mut Context<TasksFrame>) {
    let weak = cx.weak_entity();
    cx.set_global(OpenHost(weak.clone()));
    list.update(cx, |l, _| {
        l.on_open(move |id, w, cx| {
            if let (Some(id), Some(f)) = (id, weak.upgrade()) {
                open_page(&f, id, w, cx);
            }
        })
    });
}

// ── The full page ────────────────────────────────────────────────────────────

/// Open the task as the full page: the view's order to walk, the details in the centre.
pub fn open_page(frame: &Entity<TasksFrame>, id: String, window: &mut Window, cx: &mut App) {
    let (list, detail, title) = {
        let f = frame.read(cx);
        let snap = f.snapshot();
        (
            f.list().clone(),
            f.detail().clone(),
            crate::tasks_places::place_title(&f.selection(), &f.place(), &snap),
        )
    };
    let order = list.read(cx).order();
    let weak = frame.downgrade();
    let page = cx.new(|cx| {
        let mut p = TaskFullPage::new(format!("List · {title}"), order, id.clone());
        p.set_body(Some(detail.into()), cx);
        p.on_intent(move |i, w, cx| page_intent(&weak, i, w, cx));
        p
    });
    frame.update(cx, |f, cx| {
        f.select(Some(id), cx);
        f.opener.page = Some(page.clone());
        cx.notify();
    });
    let focus = page.update(cx, |p, cx| p.focus_handle(cx));
    focus.focus(window, cx);
}

fn page_intent(
    frame: &WeakEntity<TasksFrame>,
    intent: PageIntent,
    window: &mut Window,
    cx: &mut App,
) {
    let Some(f) = frame.upgrade() else { return };
    match intent {
        PageIntent::Show(id) => f.update(cx, |f, cx| f.select(Some(id), cx)),
        PageIntent::Close => close_page(&f, window, cx),
    }
}

/// Back to the view, its List focused.
pub fn close_page(frame: &Entity<TasksFrame>, window: &mut Window, cx: &mut App) {
    let list = frame.update(cx, |f, cx| {
        f.opener.page = None;
        cx.notify();
        f.list().clone()
    });
    let focus = list.update(cx, |l, cx| l.focus_handle(cx));
    focus.focus(window, cx);
}

// ── Open by id or handle ─────────────────────────────────────────────────────

/// The entry: the link is followed ("take me there"), then answered from what's loaded.
pub fn open_entity(frame: &Entity<TasksFrame>, open: OpenEntity, cx: &mut App) {
    frame.update(cx, |f, cx| {
        let o = &mut f.opener;
        o.notice = None;
        o.retry = None;
        o.page = None;
        o.link = reduce(&o.link, DeepLinkEvent::open(&open.target)).state;
        cx.notify();
    });
    evaluate(frame, cx);
}

/// Called by the frame on every snapshot (deferred): a waiting link may now be answered.
pub(crate) fn evaluate(frame: &Entity<TasksFrame>, cx: &mut App) {
    let step = {
        let f = frame.read(cx);
        if !matches!(f.opener.link.phase, DeepLinkPhase::AwaitingLoad { .. }) {
            return;
        }
        let can_lookup = f.opener.server.is_some() || cx.has_global::<TasksConnection>();
        let snap = f.snapshot();
        let order = f.list().read(cx).order();
        world_step(&f.opener.link, &snap, &order, can_lookup)
    };
    run(frame, step, cx);
}

fn world_step(
    link: &moduo_tasks_core::deep_link::DeepLinkState,
    snap: &Snapshot,
    order: &[String],
    can_lookup: bool,
) -> DeepLinkStep {
    let inputs = crate::tasks_frame::inputs_of(snap);
    let all: Vec<TaskRow> = snap
        .tasks
        .iter()
        .chain(snap.archived_tasks.iter())
        .cloned()
        .collect();
    let mut buckets = inputs.bucket_ids.clone();
    buckets.extend(inputs.archived_bucket_ids.iter().cloned());
    let rest = snap.rest_loaded;
    let handle_step =
        |id: &str| looks_like_handle(id).then(|| handle_link_step(id, &all, None, rest));
    let target = |id: &str| resolve_tasks_deep_link(id, &all, &buckets, inputs.inbox_id.as_deref());
    let in_scope = |id: &str| order.iter().any(|o| o == id);
    let world = DeepLinkWorld {
        ready: snap.loaded,
        rest_loaded: rest,
        handle_step: &handle_step,
        target: &target,
        in_scope: &in_scope,
        can_lookup,
    };
    reduce(link, DeepLinkEvent::Evaluate(world))
}

/// "MOD-142" or "mod 142": letters, then a hyphen or spaces, then digits.
fn looks_like_handle(id: &str) -> bool {
    let id = id.trim();
    let letters = id.bytes().take_while(u8::is_ascii_alphabetic).count();
    let rest = id[letters..].trim_start_matches([' ', '-']);
    (2..=5).contains(&letters)
        && rest.len() < id.len() - letters
        && (1..=9).contains(&rest.len())
        && rest.bytes().all(|b| b.is_ascii_digit())
}

fn run(frame: &Entity<TasksFrame>, step: DeepLinkStep, cx: &mut App) {
    frame.update(cx, |f, _| f.opener.link = step.state);
    for c in step.commands {
        command(frame, c, cx);
    }
}

fn step_with(
    frame: &Entity<TasksFrame>,
    cx: &mut App,
    event: impl FnOnce(&moduo_tasks_core::deep_link::DeepLinkState) -> DeepLinkStep,
) {
    let step = event(&frame.read(cx).opener.link);
    run(frame, step, cx);
}

fn command(frame: &Entity<TasksFrame>, c: DeepLinkCommand, cx: &mut App) {
    match c {
        DeepLinkCommand::OpenTask {
            task_id, snap_to, ..
        } => {
            let list = frame.update(cx, |f, cx| {
                if let Some(place) = snap_to {
                    f.pick(&place, cx);
                }
                f.list().clone()
            });
            list.update(cx, |l, cx| l.reveal(&task_id, cx));
            frame.update(cx, |f, cx| f.select(Some(task_id), cx));
        }
        DeepLinkCommand::OpenPlace { place } => frame.update(cx, |f, cx| f.pick(&place, cx)),
        DeepLinkCommand::Gone { id, external } => {
            if external {
                say_gone(frame, id, cx);
            }
        }
        DeepLinkCommand::Lookup { handle } => lookup(frame, handle, cx),
        DeepLinkCommand::Follow {
            task_id, external, ..
        } => match task_id {
            Some(id) => {
                step_with(frame, cx, |s| {
                    reduce(
                        s,
                        DeepLinkEvent::UrlChanged {
                            id: Some(&id),
                            intent: external,
                        },
                    )
                });
                evaluate(frame, cx);
            }
            None => {
                let handle = frame.read(cx).opener.link.url.clone().unwrap_or_default();
                step_with(frame, cx, |s| {
                    reduce(
                        s,
                        DeepLinkEvent::UrlChanged {
                            id: None,
                            intent: false,
                        },
                    )
                });
                if external {
                    say_gone(frame, handle, cx);
                }
            }
        },
    }
}

/// "Private item" at once; "Deleted task" once Recently deleted says so.
fn say_gone(frame: &Entity<TasksFrame>, id: String, cx: &mut App) {
    let server = frame.update(cx, |f, cx| {
        f.opener.notice = Some(LinkNotice::Private(id.clone()));
        cx.notify();
        f.opener.server()
    });
    let check = server.deleted(&frame.downgrade(), &id, cx);
    let weak = frame.downgrade();
    cx.spawn(async move |cx| {
        if check.await {
            weak.update(cx, |f, cx| {
                if f.opener.notice == Some(LinkNotice::Private(id.clone())) {
                    f.opener.notice = Some(LinkNotice::Gone(id));
                    cx.notify();
                }
            })
            .ok();
        }
    })
    .detach();
}

/// Ask the server for a handle; a failure is asked again in 30 s.
fn lookup(frame: &Entity<TasksFrame>, handle: String, cx: &mut App) {
    let (server, ws) = {
        let f = frame.read(cx);
        (f.opener.server(), f.workspace().to_string())
    };
    let answer = server.lookup(&ws, &handle, cx);
    let weak = frame.downgrade();
    cx.spawn(async move |cx| {
        let answer = answer.await;
        let Some(frame) = weak.upgrade() else { return };
        cx.update(|cx| match answer {
            Ok(task_id) => step_with(&frame, cx, |s| {
                reduce(
                    s,
                    DeepLinkEvent::HandleResolved {
                        handle: &handle,
                        task_id: task_id.as_deref(),
                    },
                )
            }),
            Err(()) => {
                let cursor = frame.read(cx).cursor().map(str::to_string);
                let now = jiff::Timestamp::now().as_millisecond();
                step_with(&frame, cx, |s| {
                    reduce(
                        s,
                        DeepLinkEvent::HandleFailed {
                            handle: &handle,
                            now,
                            cursor: cursor.as_deref(),
                        },
                    )
                });
                retry_later(&frame, cx);
            }
        });
    })
    .detach();
}

fn retry_later(frame: &Entity<TasksFrame>, cx: &mut App) {
    let weak = frame.downgrade();
    let task = cx.spawn(async move |cx| {
        cx.background_executor()
            .timer(Duration::from_millis(HANDLE_RETRY_MS as u64))
            .await;
        let Some(frame) = weak.upgrade() else { return };
        cx.update(|cx| {
            step_with(&frame, cx, |s| reduce(s, DeepLinkEvent::Retry));
            evaluate(&frame, cx);
        });
    });
    frame.update(cx, |f, _| f.opener.retry = Some(task));
}

/// The cursor moved: a failed handle link lets go once you pick another task.
pub(crate) fn cursor_moved(o: &mut Opener, id: Option<&str>) {
    o.link = reduce(&o.link, DeepLinkEvent::CursorMoved { id }).state;
}

// ── What the centre and the right pane draw ──────────────────────────────────

/// The followed link's notice, above the view.
pub(crate) fn notice_bar(frame: &Entity<TasksFrame>, cx: &App) -> Option<AnyElement> {
    let notice = frame.read(cx).opener.notice.clone()?;
    let weak = frame.downgrade();
    Some(
        moduo_ui::findable(
            div()
                .id("link-notice")
                .aria_label(SharedString::from(notice.words())),
        )
        .flex()
        .items_center()
        .gap(sp(2.))
        .px(sp(4.))
        .py(sp(2.))
        .child(notice.words())
        .child(div().flex_1())
        .child(
            Button::new("link-notice-back", "Back")
                .variant(ButtonVariant::Ghost)
                .on_click(move |_, cx| {
                    weak.update(cx, |f, cx| {
                        f.opener.notice = None;
                        cx.notify();
                    })
                    .ok();
                }),
        )
        .into_any_element(),
    )
}

/// The agent session lines under the open task (`task-agent-session.tsx`), in the right pane.
pub(crate) fn agent_panel(frame: &TasksFrame, cx: &App) -> Option<AnyElement> {
    let id = frame.cursor()?;
    let snap = frame.snapshot();
    let clock = moduo_tasks_ui::words::Clock::system(false);
    let lines = moduo_tasks_ui::agent_session::agent_session_lines(
        &snap.agent_sessions,
        id,
        Some(frame.user()),
        &|_| None,
        &clock,
        cx,
    )?;
    Some(
        moduo_ui::findable(div().id("detail-agent-session").aria_label("Agent session"))
            .px(sp(2.))
            .py(sp(1.))
            .child(lines)
            .into_any_element(),
    )
}
