//! The detail pane's Waiting, Blocked by, Blocks and Linked sections (NT-43;
//! `task-detail-collections.tsx`): waiting marks are added and removed, a blocker is picked (a cycle is
//! refused before anything is written), and a task dropped on the pane is linked once.
//!
//! The traps: links are the spine's, so this lists them read-only and asks for a task-to-task link
//! only; "already linked" is checked before asking (`.claude/rules/ui-drag.md`).

use std::rc::Rc;
use std::sync::Arc;

use moduo_tasks_core::subtasks::would_create_cycle;
use moduo_tasks_store::store::Snapshot;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{
    div, prelude::*, AnyElement, App, Context, Entity, SharedString, Subscription, Window,
};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{Button, IconButton, TextField, TextFieldEvent};
use moduo_ui::space::sp;
use moduo_ui::theme;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RelationIntent {
    AddWaiting {
        task_id: String,
        label: String,
    },
    RemoveWaiting {
        id: String,
    },
    AddBlocker {
        task_id: String,
        blocker_id: String,
    },
    RemoveBlocker {
        task_id: String,
        blocker_id: String,
    },
    /// A task-to-task link through the spine.
    Link {
        task_id: String,
        other_id: String,
    },
}

pub type OnRelationIntent = Rc<dyn Fn(RelationIntent, &mut Window, &mut App)>;

const CYCLE: &str = "That would create a cycle — these tasks already depend on each other.";

pub struct RelationsPanel {
    task_id: String,
    snap: Arc<Snapshot>,
    links: Vec<String>,
    picking: bool,
    error: Option<String>,
    adding: Option<(Entity<TextField>, Subscription)>,
    on_intent: Option<OnRelationIntent>,
    pending: Vec<RelationIntent>,
}

impl RelationsPanel {
    pub fn new(task_id: String, snap: Arc<Snapshot>, links: Vec<String>) -> Self {
        Self {
            task_id,
            snap,
            links,
            picking: false,
            error: None,
            adding: None,
            on_intent: None,
            pending: Vec::new(),
        }
    }

    pub fn on_intent(&mut self, f: impl Fn(RelationIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }

    pub fn set_snapshot(
        &mut self,
        snap: Arc<Snapshot>,
        links: Vec<String>,
        cx: &mut Context<Self>,
    ) {
        self.snap = snap;
        self.links = links;
        cx.notify();
    }

    /// Queued and sent from the next frame, which has a window (a drop arrives without one).
    fn emit(&mut self, intent: RelationIntent, cx: &mut Context<Self>) {
        self.pending.push(intent);
        cx.notify();
    }

    /// A task dropped on the pane: linked once, never to itself.
    pub fn drop_task(&mut self, other_id: String, cx: &mut Context<Self>) {
        if other_id == self.task_id || self.links.contains(&other_id) {
            return;
        }
        self.links.push(other_id.clone());
        self.emit(
            RelationIntent::Link {
                task_id: self.task_id.clone(),
                other_id,
            },
            cx,
        );
        cx.notify();
    }

    fn title(&self, id: &str) -> String {
        self.snap.tasks.iter().find(|t| t.id == id).map_or_else(
            || "Untitled".into(),
            |t| {
                if t.title.trim().is_empty() {
                    "Untitled".into()
                } else {
                    t.title.clone()
                }
            },
        )
    }

    fn pick(&mut self, blocker: String, cx: &mut Context<Self>) {
        let edges: Vec<(String, String)> = self
            .snap
            .relations
            .iter()
            .map(|r| (r.blocker_task_id.clone(), r.blocked_task_id.clone()))
            .collect();
        self.picking = false;
        if would_create_cycle(&blocker, &self.task_id, &edges) {
            self.error = Some(CYCLE.into());
        } else {
            self.error = None;
            self.emit(
                RelationIntent::AddBlocker {
                    task_id: self.task_id.clone(),
                    blocker_id: blocker,
                },
                cx,
            );
        }
        cx.notify();
    }

    fn start_waiting(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let field = cx.new(|cx| {
            TextField::single_line("relations-waiting-input", window, cx).placeholder("Waiting on…")
        });
        let sub = cx.subscribe_in(&field, window, |p, _, e: &TextFieldEvent, _, cx| match e {
            TextFieldEvent::Commit(v) => {
                let label = v.trim().to_string();
                p.adding = None;
                if !label.is_empty() {
                    p.emit(
                        RelationIntent::AddWaiting {
                            task_id: p.task_id.clone(),
                            label,
                        },
                        cx,
                    );
                }
                cx.notify();
            }
            TextFieldEvent::Cancel => {
                p.adding = None;
                cx.notify();
            }
            TextFieldEvent::Change(_) => {}
        });
        let handle = field.read(cx).focus_handle(cx);
        window.defer(cx, move |w, cx| handle.focus(w, cx));
        self.adding = Some((field, sub));
        cx.notify();
    }

    fn line(
        &self,
        id: String,
        text: String,
        remove: Option<RelationIntent>,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let mut row = div().flex().items_center().gap(sp(2.)).child(
            findable(
                div()
                    .id(SharedString::from(id.clone()))
                    .aria_label(SharedString::from(text.clone())),
            )
            .flex_1()
            .child(text.clone()),
        );
        if let Some(intent) = remove {
            let me = cx.entity().downgrade();
            row = row.child(
                IconButton::new(
                    SharedString::from(format!("{id}-remove")),
                    IconName::X,
                    format!("Remove {text}"),
                )
                .on_click(move |_, cx| {
                    let intent = intent.clone();
                    me.update(cx, |p, cx| p.emit(intent, cx)).ok();
                }),
            );
        }
        row.into_any_element()
    }

    fn heading(&self, text: &'static str, cx: &App) -> impl IntoElement {
        div()
            .text_color(theme::color(cx, Token::MutedForeground))
            .child(text)
    }
}

impl Render for RelationsPanel {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        if let Some(f) = self.on_intent.clone() {
            for intent in std::mem::take(&mut self.pending) {
                let f = f.clone();
                window.defer(cx, move |w, cx| f(intent, w, cx));
            }
        }
        let me = cx.entity().downgrade();
        let tid = self.task_id.clone();

        let mut waiting = div()
            .flex()
            .flex_col()
            .gap(sp(1.))
            .child(self.heading("Waiting on", cx));
        let marks: Vec<_> = self
            .snap
            .waiting
            .iter()
            .filter(|w| w.task_id == tid)
            .cloned()
            .collect();
        for w in marks {
            let text = w
                .label
                .clone()
                .or(w.reference.clone())
                .unwrap_or_else(|| "Someone".into());
            let line = self.line(
                format!("relations-waiting-{}", w.id),
                text,
                Some(RelationIntent::RemoveWaiting { id: w.id.clone() }),
                cx,
            );
            waiting = waiting.child(line);
        }
        waiting = match &self.adding {
            Some((field, _)) => waiting.child(field.clone()),
            None => {
                let m = me.clone();
                waiting.child(
                    Button::new("relations-waiting-add", "Add waiting").on_click(move |w, cx| {
                        m.update(cx, |p, cx| p.start_waiting(w, cx)).ok();
                    }),
                )
            }
        };

        let blockers: Vec<String> = self
            .snap
            .relations
            .iter()
            .filter(|r| r.blocked_task_id == tid)
            .map(|r| r.blocker_task_id.clone())
            .collect();
        let blocks: Vec<String> = self
            .snap
            .relations
            .iter()
            .filter(|r| r.blocker_task_id == tid)
            .map(|r| r.blocked_task_id.clone())
            .collect();
        let mut blocked_by = div()
            .flex()
            .flex_col()
            .gap(sp(1.))
            .child(self.heading("Blocked by", cx));
        for b in &blockers {
            let intent = RelationIntent::RemoveBlocker {
                task_id: tid.clone(),
                blocker_id: b.clone(),
            };
            let line = self.line(
                format!("relations-blocked-by-{b}"),
                self.title(b),
                Some(intent),
                cx,
            );
            blocked_by = blocked_by.child(line);
        }
        let m = me.clone();
        blocked_by = blocked_by.child(
            Button::new("relations-blocker-add", "Add blocker").on_click(move |_, cx| {
                m.update(cx, |p, cx| {
                    p.picking = !p.picking;
                    cx.notify();
                })
                .ok();
            }),
        );
        if self.picking {
            let candidates: Vec<String> = self
                .snap
                .tasks
                .iter()
                .filter(|t| t.id != tid && t.deleted_at.is_none() && !blockers.contains(&t.id))
                .map(|t| t.id.clone())
                .collect();
            for c in candidates {
                let m = me.clone();
                let id = c.clone();
                blocked_by = blocked_by.child(
                    Button::new(
                        SharedString::from(format!("relations-blocker-pick-{c}")),
                        self.title(&c),
                    )
                    .on_click(move |_, cx| {
                        let id = id.clone();
                        m.update(cx, |p, cx| p.pick(id, cx)).ok();
                    }),
                );
            }
        }
        if let Some(err) = self.error.clone() {
            blocked_by = blocked_by.child(
                findable(
                    div()
                        .id("relations-error")
                        .aria_label(SharedString::from(err.clone())),
                )
                .text_color(theme::color(cx, Token::Destructive))
                .child(err),
            );
        }

        let mut blocks_el = div()
            .flex()
            .flex_col()
            .gap(sp(1.))
            .child(self.heading("Blocks", cx));
        for b in &blocks {
            let line = self.line(format!("relations-blocks-{b}"), self.title(b), None, cx);
            blocks_el = blocks_el.child(line);
        }

        let mut linked = div()
            .flex()
            .flex_col()
            .gap(sp(1.))
            .child(self.heading("Linked", cx));
        for l in self.links.clone() {
            let line = self.line(format!("relations-linked-{l}"), self.title(&l), None, cx);
            linked = linked.child(line);
        }

        div()
            .flex()
            .flex_col()
            .gap(sp(4.))
            .child(waiting)
            .child(blocked_by)
            .child(blocks_el)
            .child(linked)
    }
}
