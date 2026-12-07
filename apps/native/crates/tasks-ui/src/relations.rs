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
use moduo_ui::primitives::{Button, CollectionHeader, IconButton, TextField, TextFieldEvent};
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
    /// Linked's "+": the tasks it can link, listed.
    link_picking: bool,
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
            link_picking: false,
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
        let mut row = div()
            .flex()
            .items_center()
            .gap(sp(2.))
            .min_h(theme::px(cx, Token::RowH))
            .px(sp(1.))
            .child(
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

    /// A section's header (`CollectionHeader`): its label, its count when it has rows, its "+".
    fn heading(
        &self,
        text: &'static str,
        count: usize,
        add: Option<(&'static str, &'static str, AddPress)>,
    ) -> impl IntoElement {
        let mut h = CollectionHeader::new(text);
        if count > 0 {
            h = h.count(count.to_string());
        }
        if let Some((id, label, f)) = add {
            h = h
                .action(IconButton::new(id, IconName::Plus, label).on_click(move |w, cx| f(w, cx)));
        }
        div().when(count > 0, |el| el.mb(sp(1.))).child(h)
    }
}

type AddPress = Box<dyn Fn(&mut Window, &mut App)>;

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

        let marks: Vec<_> = self
            .snap
            .waiting
            .iter()
            .filter(|w| w.task_id == tid)
            .cloned()
            .collect();
        // Shown only with marks or while adding (React reveals it from the properties).
        let waiting_shown = !marks.is_empty() || self.adding.is_some();
        let m = me.clone();
        let mut waiting = div().flex().flex_col().child(self.heading(
            "Waiting on",
            marks.len(),
            Some((
                "relations-waiting-add",
                "Add waiting",
                Box::new(move |w, cx| {
                    m.update(cx, |p, cx| p.start_waiting(w, cx)).ok();
                }),
            )),
        ));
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
        if let Some((field, _)) = &self.adding {
            waiting = waiting.child(field.clone());
        }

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
        let m = me.clone();
        let mut blocked_by = div().flex().flex_col().child(self.heading(
            "Blocked by",
            blockers.len(),
            Some((
                "relations-blocker-add",
                "Add blocker",
                Box::new(move |_, cx| {
                    m.update(cx, |p, cx| {
                        p.picking = !p.picking;
                        cx.notify();
                    })
                    .ok();
                }),
            )),
        ));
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

        let mut blocks_el =
            div()
                .flex()
                .flex_col()
                .child(self.heading("Blocks", blocks.len(), None));
        for b in &blocks {
            let line = self.line(format!("relations-blocks-{b}"), self.title(b), None, cx);
            blocks_el = blocks_el.child(line);
        }

        let m = me.clone();
        let mut linked = div().flex().flex_col().child(self.heading(
            "Linked",
            self.links.len(),
            Some((
                "relations-link-add",
                "Link a task",
                Box::new(move |_, cx| {
                    m.update(cx, |p, cx| {
                        p.link_picking = !p.link_picking;
                        cx.notify();
                    })
                    .ok();
                }),
            )),
        ));
        for l in self.links.clone() {
            let line = self.line(format!("relations-linked-{l}"), self.title(&l), None, cx);
            linked = linked.child(line);
        }
        if self.link_picking {
            let candidates: Vec<String> = self
                .snap
                .tasks
                .iter()
                .filter(|t| t.id != tid && t.deleted_at.is_none() && !self.links.contains(&t.id))
                .map(|t| t.id.clone())
                .collect();
            for c in candidates {
                let (m, id) = (me.clone(), c.clone());
                linked = linked.child(
                    Button::new(
                        SharedString::from(format!("relations-link-pick-{c}")),
                        self.title(&c),
                    )
                    .on_click(move |_, cx| {
                        let id = id.clone();
                        m.update(cx, |p, cx| {
                            p.link_picking = false;
                            p.drop_task(id, cx);
                        })
                        .ok();
                    }),
                );
            }
        }

        // Waiting and Blocks only when present, as React shows them.
        div()
            .flex()
            .flex_col()
            .gap(sp(3.))
            .when(waiting_shown, |el| el.child(waiting))
            .child(blocked_by)
            .when(!blocks.is_empty(), |el| el.child(blocks_el))
            .child(linked)
    }
}
