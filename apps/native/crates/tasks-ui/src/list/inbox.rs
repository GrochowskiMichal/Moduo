//! The Inbox's triage on the List (NT-37; `inbox-view.tsx`; old `list_inbox.rs`): 1 files the
//! cursor's task into a project, 2 declines it (someone else's goes back with a note, your own
//! becomes Won't do), 3 marks it a duplicate of another Inbox task, H snoozes it (Tomorrow, Next
//! week). Each pushes one `InboxIntent` (the owner's command offers the Undo) and the cursor moves
//! to the next item. Also q (queue) and ⇧F (Focus on this) on the cursor's row.
//!
//! The trap: the keys work only in the Inbox, and never with a modifier (the registry binds them
//! bare).

use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_tasks_core::inbox::{decline_mode, snooze_choices, split_snoozed, DeclineMode};
use std::marker::PhantomData;

use moduo_tokens::Token;
use moduo_ui::primitives::{DropdownMenu, MenuState, Overlays};
use moduo_ui::rune::{self, El, TextEdit};
use moduo_ui::sp;

use super::draw::{filled_shell, menu_model, EditField};
use super::{ListState, DECLINE_NOTE_KEY, TRIAGE_ANCHOR};
use crate::choices::{Choice, Choices};
use crate::host::TasksHost;
use crate::intent::InboxIntent;
use crate::ui::{Ctx, Out, TasksUi};
use crate::words::Clock;
use crate::TasksIntent;

/// Which triage menu is open, on which task.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TriageMenu {
    File,
    Duplicate,
    Snooze,
}

impl ListState {
    /// The Inbox's rows without the snoozed ones still held.
    pub(crate) fn without_snoozed(&self, rows: Vec<Arc<Task>>, clock: &Clock) -> Vec<Arc<Task>> {
        if self.snoozed.is_empty() {
            return rows;
        }
        let ids: Vec<String> = rows.iter().map(|t| t.id.clone()).collect();
        let today = clock.now.date().to_string();
        let split = split_snoozed(&ids, &self.snoozed, &today, &Default::default());
        rows.into_iter()
            .filter(|t| !split.snoozed.contains(&t.id))
            .collect()
    }

    /// q on a row: in or out of my queue.
    pub fn toggle_queue_key(&mut self, ctx: &Ctx, out: &mut Out) -> bool {
        match (*ctx.cursor).clone().filter(|_| *ctx.can_edit) {
            Some(id) => {
                out.push(TasksIntent::ToggleQueue(id));
                true
            }
            None => false,
        }
    }

    /// ⇧F on a row: "Focus on this", it goes on the Now card (`list-keys.ts` focus-on).
    pub fn focus_on_key(&mut self, ctx: &Ctx, out: &mut Out) -> bool {
        match (*ctx.cursor).clone().filter(|_| *ctx.can_edit) {
            Some(id) => {
                out.push(TasksIntent::FocusOn(id));
                true
            }
            None => false,
        }
    }

    fn triage_target(&self, ctx: &Ctx) -> Option<String> {
        if self.place != "inbox" || !*ctx.can_edit {
            return None;
        }
        (*ctx.cursor)
            .clone()
            .filter(|id| self.kept.contains_key(id))
    }

    /// The row after this one (else the one before) takes the cursor.
    fn advance(&self, id: &str, out: &mut Out) {
        let order = self.order();
        let at = order.iter().position(|o| o == id);
        let next = at.and_then(|i| {
            order
                .get(i + 1)
                .or_else(|| i.checked_sub(1).and_then(|j| order.get(j)))
        });
        out.cursor(next.cloned());
    }

    /// A triage chosen: the intent goes out and the cursor moves on.
    pub fn triaged(&mut self, intent: InboxIntent, out: &mut Out) {
        let id = match &intent {
            InboxIntent::Accept { id, .. }
            | InboxIntent::Decline { id, .. }
            | InboxIntent::Duplicate { id, .. }
            | InboxIntent::Snooze { id, .. } => id.clone(),
        };
        self.triage_menu = None;
        self.decline_note = None;
        out.push(TasksIntent::Inbox(intent));
        self.advance(&id, out);
    }

    /// 1 · 3 · H: opens that triage menu on the cursor's task. False outside the Inbox.
    pub fn triage_menu(&mut self, kind: TriageMenu, ctx: &Ctx) -> bool {
        let Some(id) = self.triage_target(ctx) else {
            return false;
        };
        self.triage_menu = Some((kind, id));
        true
    }

    pub fn open_triage_menu(&self) -> Option<(TriageMenu, &str)> {
        self.triage_menu.as_ref().map(|(k, id)| (*k, id.as_str()))
    }

    pub fn close_triage_menu(&mut self) {
        self.triage_menu = None;
    }

    /// 2: your own task becomes Won't do at once; someone else's asks for a note first.
    pub fn triage_decline(&mut self, ctx: &Ctx, out: &mut Out) -> bool {
        let Some(id) = self.triage_target(ctx) else {
            return false;
        };
        let Some(task) = self.kept.get(&id).map(|k| k.task.clone()) else {
            return false;
        };
        let me = Some(ctx.snapshot.user_id.as_str()).filter(|m| !m.is_empty());
        if decline_mode(&task, me) == DeclineMode::WontDo {
            self.triaged(
                InboxIntent::Decline {
                    id,
                    note: String::new(),
                    hand_back: false,
                },
                out,
            );
            return true;
        }
        self.decline_note = Some((id, TextEdit::default()));
        out.focus(DECLINE_NOTE_KEY);
        true
    }

    /// ⏎ in the decline note: the task goes back with the (trimmed) note.
    pub fn decline_commit(&mut self, out: &mut Out) {
        let Some((id, edit)) = self.decline_note.take() else {
            return;
        };
        let note = edit.text.trim().to_string();
        self.triaged(
            InboxIntent::Decline {
                id,
                note,
                hand_back: true,
            },
            out,
        );
    }

    /// Esc in the decline note.
    pub fn decline_cancel(&mut self) {
        self.decline_note = None;
    }

    /// The open triage menu's rows.
    pub fn triage_choices(&self, ctx: &Ctx) -> Option<Choices> {
        let (kind, id) = self.triage_menu.clone()?;
        let item = |item_id: String, label: String, intent: InboxIntent| {
            Choice::action(item_id, label).ui(move |t| t.list.triaged(intent.clone(), &mut t.out))
        };
        let items = match kind {
            TriageMenu::File => ctx
                .snapshot
                .buckets
                .iter()
                .filter(|b| !b.is_system && b.archived_at.is_none())
                .map(|b| {
                    item(
                        format!("inbox-file-{}", b.id),
                        b.name.clone(),
                        InboxIntent::Accept {
                            id: id.clone(),
                            project_id: b.id.clone(),
                        },
                    )
                })
                .collect(),
            TriageMenu::Duplicate => self
                .order()
                .into_iter()
                .filter(|o| *o != id)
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
                            id: id.clone(),
                            original_id: o,
                        },
                    ))
                })
                .collect(),
            TriageMenu::Snooze => snooze_choices(&ctx.clock.now, 1)
                .into_iter()
                .map(|(label, until)| {
                    let slug = label.to_lowercase().replace(' ', "-");
                    item(
                        format!("inbox-snooze-{slug}"),
                        label,
                        InboxIntent::Snooze {
                            id: id.clone(),
                            until,
                        },
                    )
                })
                .collect(),
        };
        Some(Choices::new(items))
    }
}

fn note_edit(t: &mut TasksUi) -> &mut TextEdit {
    let l = &mut t.list;
    match &mut l.decline_note {
        Some((_, e)) => e,
        None => &mut l.scratch,
    }
}

fn triage_lens<S: TasksHost>(s: &mut S) -> &mut MenuState {
    let l = &mut s.tasks().list;
    let k = l.triage_key();
    l.menus.triage.adopt(k)
}

/// The open triage menu, or the decline note, at the top of the List: the note's field
/// (`px-2`, "A note (optional)"), else the menu (`inbox-triage-menu`) pushed to `ov` under an
/// anchor across the top of the List.
pub fn inbox_triage_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> Option<El> {
    let l = &t.list;
    if let Some((_, edit)) = &l.decline_note {
        let field = EditField::<S> {
            key: DECLINE_NOTE_KEY,
            access: note_edit,
            placeholder: "A note (optional)",
            submit: |t| t.list.decline_commit(&mut t.out),
            cancel: |t| {
                t.list.decline_cancel();
                t.out.focus(super::LIST_KEY);
            },
            change: None,
            blur: None,
            _s: PhantomData,
        }
        .build(edit, Token::TextSm);
        return Some(
            rune::row()
                .key("inbox-decline-note")
                .px(sp(2.))
                .child(filled_shell(DECLINE_NOTE_KEY, field, edit.focused)),
        );
    }
    let key = l.triage_key();
    let state = l.menus.triage.shown(key.as_deref())?;
    let choices = l.triage_choices(&t.ctx)?;
    let model = menu_model::<S>(&choices, |t| t.list.close_triage_menu());
    // The menu hangs from this strip (the old empty trigger); the primitive's own wrapper is
    // dropped, the strip carries its anchor key.
    let _ = DropdownMenu::new(
        "inbox-triage-menu",
        rune::el(),
        model,
        &state,
        triage_lens::<S>,
    )
    .build(ov);
    Some(rune::row().key(TRIAGE_ANCHOR).w_full().h(0.0))
}
