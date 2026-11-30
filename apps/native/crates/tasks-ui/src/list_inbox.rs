//! The Inbox's triage on the List (NT-37; `inbox-view.tsx`): 1 files the cursor's task into a project, 2
//! declines it (someone else's goes back with a note, your own becomes Won't do), 3 marks it a
//! duplicate of another Inbox task, H snoozes it (Tomorrow, Next week). Each reports one
//! `InboxIntent` (the owner's command offers the Undo) and the cursor moves to the next item.
//! Apart from the List host to keep it under 32 KB.
//!
//! The trap: the keys work only in the Inbox, and never with a modifier (the registry binds them
//! bare).

use std::cell::Cell;
use std::rc::Rc;

use moduo_tasks_core::inbox::{decline_mode, snooze_choices, DeclineMode};
use moduo_ui::gpui::{
    div, prelude::*, AnyElement, App, Context, Entity, SharedString, Subscription, Window,
};
use moduo_ui::primitives::{DropdownMenu, MenuItem, MenuModel, TextField, TextFieldEvent};
use moduo_ui::space::sp;

use super::TaskList;

/// What a triage asks the owner for.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum InboxIntent {
    /// File it into a project, assigned to you.
    Accept { id: String, project_id: String },
    /// `hand_back`: someone else's goes back to them with the note; else Won't do.
    Decline {
        id: String,
        note: String,
        hand_back: bool,
    },
    /// Its links move over and its comments are copied to `original_id`, then Won't do.
    Duplicate { id: String, original_id: String },
    /// Out of the list until `until` (a day key) or a comment.
    Snooze { id: String, until: String },
}

pub type OnInbox = Rc<dyn Fn(InboxIntent, &mut Window, &mut App)>;

/// Which triage menu is open, on which task.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TriageMenu {
    File,
    Duplicate,
    Snooze,
}

/// The triage state the List keeps.
#[derive(Default)]
pub struct Triage {
    pub menu: Option<(TriageMenu, String)>,
    pub request: Rc<Cell<bool>>,
    pub note: Option<(String, Entity<TextField>, Subscription)>,
}

impl TaskList {
    /// This person's snoozes in this workspace (synced preferences).
    pub fn set_snoozed(
        &mut self,
        snoozed: Vec<(String, moduo_tasks_core::inbox::InboxSnooze)>,
        cx: &mut Context<Self>,
    ) {
        if snoozed != self.snoozed {
            self.snoozed = snoozed;
            self.rebuild();
            cx.notify();
        }
    }

    /// The Inbox's rows without the snoozed ones still held.
    pub(super) fn without_snoozed(
        &self,
        rows: Vec<moduo_contracts::model::Task>,
    ) -> Vec<moduo_contracts::model::Task> {
        if self.snoozed.is_empty() {
            return rows;
        }
        let ids: Vec<String> = rows.iter().map(|t| t.id.clone()).collect();
        let today = self.clock.now.date().to_string();
        let split = moduo_tasks_core::inbox::split_snoozed(
            &ids,
            &self.snoozed,
            &today,
            &Default::default(),
        );
        rows.into_iter()
            .filter(|t| !split.snoozed.contains(&t.id))
            .collect()
    }

    /// q on a row: in or out of my queue.
    pub fn on_toggle_queue(&mut self, f: impl Fn(String, &mut Window, &mut App) + 'static) {
        self.on_toggle_queue = Some(Rc::new(f));
    }

    pub(super) fn toggle_queue_key(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.owns_key(window, cx) || !self.can_edit {
            return;
        }
        let (Some(id), Some(f)) = (self.cursor.clone(), self.on_toggle_queue.clone()) else {
            return;
        };
        window.defer(cx, move |w, cx| f(id, w, cx));
    }

    /// ⇧F on a row: "Focus on this", it goes on the Now card (`list-keys.ts` focus-on, call 31).
    pub fn on_focus_on(&mut self, f: impl Fn(String, &mut Window, &mut App) + 'static) {
        self.on_focus_on = Some(Rc::new(f));
    }

    pub(super) fn focus_on_key(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.owns_key(window, cx) || !self.can_edit {
            return;
        }
        let (Some(id), Some(f)) = (self.cursor.clone(), self.on_focus_on.clone()) else {
            return;
        };
        window.defer(cx, move |w, cx| f(id, w, cx));
    }

    pub fn on_inbox(&mut self, f: impl Fn(InboxIntent, &mut Window, &mut App) + 'static) {
        self.on_inbox = Some(Rc::new(f));
    }

    fn triage_target(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Option<String> {
        if !self.owns_key(window, cx) || self.place != "inbox" || !self.can_edit {
            return None;
        }
        self.cursor.clone().filter(|id| self.kept.contains_key(id))
    }

    /// The row after this one (else the one before) takes the cursor.
    fn advance(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        let order = self.order();
        let at = order.iter().position(|o| o == id);
        let next = at.and_then(|i| {
            order
                .get(i + 1)
                .or_else(|| i.checked_sub(1).and_then(|j| order.get(j)))
        });
        self.report(next.cloned(), window, cx);
    }

    fn triaged(&mut self, intent: InboxIntent, window: &mut Window, cx: &mut Context<Self>) {
        let id = match &intent {
            InboxIntent::Accept { id, .. }
            | InboxIntent::Decline { id, .. }
            | InboxIntent::Duplicate { id, .. }
            | InboxIntent::Snooze { id, .. } => id.clone(),
        };
        self.triage.menu = None;
        self.triage.note = None;
        if let Some(f) = self.on_inbox.clone() {
            window.defer(cx, move |w, cx| f(intent, w, cx));
        }
        self.advance(&id, window, cx);
        cx.notify();
    }

    pub(super) fn triage_menu(
        &mut self,
        kind: TriageMenu,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let Some(id) = self.triage_target(window, cx) else {
            return;
        };
        self.triage.menu = Some((kind, id));
        self.triage.request.set(true);
        cx.notify();
    }

    pub(super) fn triage_decline(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(id) = self.triage_target(window, cx) else {
            return;
        };
        let Some(task) = self.kept.get(&id).map(|k| k.task.clone()) else {
            return;
        };
        let me = Some(self.snapshot.user_id.as_str()).filter(|m| !m.is_empty());
        if decline_mode(&task, me) == DeclineMode::WontDo {
            self.triaged(
                InboxIntent::Decline {
                    id,
                    note: String::new(),
                    hand_back: false,
                },
                window,
                cx,
            );
            return;
        }
        let field = cx.new(|cx| {
            TextField::single_line("inbox-decline-note", window, cx)
                .placeholder("A note (optional)")
        });
        let tid = id.clone();
        let sub = cx.subscribe_in(
            &field,
            window,
            move |l, _, e: &TextFieldEvent, w, cx| match e {
                TextFieldEvent::Commit(note) => {
                    let note = note.trim().to_string();
                    l.triaged(
                        InboxIntent::Decline {
                            id: tid.clone(),
                            note,
                            hand_back: true,
                        },
                        w,
                        cx,
                    );
                }
                TextFieldEvent::Cancel => {
                    l.triage.note = None;
                    cx.notify();
                }
                TextFieldEvent::Change(_) => {}
            },
        );
        field.read(cx).focus_handle(cx).focus(window, cx);
        self.triage.note = Some((id, field, sub));
        cx.notify();
    }

    fn triage_items(&self, kind: TriageMenu, id: &str, cx: &mut Context<Self>) -> Vec<MenuItem> {
        let me = cx.entity().downgrade();
        let item = |item_id: String, label: String, intent: InboxIntent| {
            let me = me.clone();
            MenuItem::action(item_id, label).on_select(move |w, cx| {
                let intent = intent.clone();
                me.update(cx, |l, cx| l.triaged(intent, w, cx)).ok();
            })
        };
        match kind {
            TriageMenu::File => self
                .snapshot
                .buckets
                .iter()
                .filter(|b| !b.is_system && b.archived_at.is_none())
                .map(|b| {
                    item(
                        format!("inbox-file-{}", b.id),
                        b.name.clone(),
                        InboxIntent::Accept {
                            id: id.into(),
                            project_id: b.id.clone(),
                        },
                    )
                })
                .collect(),
            TriageMenu::Duplicate => self
                .order()
                .into_iter()
                .filter(|o| o != id)
                .filter_map(|o| {
                    let title = self.kept.get(&o)?.task.title.clone();
                    Some(item(
                        format!("inbox-dup-{o}"),
                        if title.is_empty() {
                            "Untitled".into()
                        } else {
                            title
                        },
                        InboxIntent::Duplicate {
                            id: id.into(),
                            original_id: o,
                        },
                    ))
                })
                .collect(),
            TriageMenu::Snooze => snooze_choices(&self.clock.now, 1)
                .into_iter()
                .map(|(label, until)| {
                    let slug = label.to_lowercase().replace(' ', "-");
                    item(
                        format!("inbox-snooze-{slug}"),
                        label,
                        InboxIntent::Snooze {
                            id: id.into(),
                            until,
                        },
                    )
                })
                .collect(),
        }
    }

    /// The open triage menu, or the decline note, drawn at the top of the List.
    pub(super) fn inbox_triage(&mut self, cx: &mut Context<Self>) -> Option<AnyElement> {
        if let Some((_, field, _)) = &self.triage.note {
            return Some(div().px(sp(2.)).child(field.clone()).into_any_element());
        }
        let (kind, id) = self.triage.menu.clone()?;
        let items = self.triage_items(kind, &id, cx);
        let model = MenuModel::new(items);
        Some(
            DropdownMenu::new(
                SharedString::from("inbox-triage-menu"),
                div(),
                move |_, _| model.clone(),
            )
            .toggle_on(self.triage.request.clone())
            .into_any_element(),
        )
    }
}
