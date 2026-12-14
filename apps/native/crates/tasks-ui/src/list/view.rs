//! The List drawn (old `list.rs` `Render for TaskList`): the view header, the Inbox's note and
//! triage, the bulk status menu, the inline capture, the truncation strip, then the body
//! (skeleton, no match, empty, or the virtualised rows under one row menu), and the floating
//! surfaces the rows open (pickers, the due panel, Move all, a late row's Move, the drag card).
//!
//! The trap: a virtual row is built from `&S` alone (the host gives no `&TasksUi` back), so the
//! rows' facts and context are worked out once per view pass and captured ([`RowCx`],
//! [`LinesCx`], the items behind one `Rc`).

use std::borrow::Cow;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::rc::Rc;

use moduo_tokens::Token;
use moduo_ui::primitives::{
    Align, DropdownMenu, MenuState, Overlays, Popover, VirtualStack, OVERSCAN,
};
use moduo_ui::rune::{self, El, KeyEvent, TextEdit, Tx};
use moduo_ui::text::{self, Family};
use moduo_ui::{sp, theme};

use super::draw::menu_model;
use super::lines::{line, LinesCx};
use super::{
    capture_bar_view, drag_overlay_view, inbox_triage_view, measured, row_drag, row_menu_view,
    task_row_editing_view, DragMark, ListBody, ListState, Picker, BULK_ANCHOR, LATE_MOVE_ANCHOR,
    LIST_KEY, MOVE_ALL_ANCHOR,
};
use crate::columns::RowColumns;
use crate::facts::RowFacts;
use crate::host::{on_key, TasksHost};
use crate::keys;
use crate::layout::Item;
use crate::row::{late_fixes_view, task_row, RowCx, DUE_ANCHOR};
use crate::states;
use crate::ui::{Ctx, TasksUi};

/// The virtual stack's key (its rows are `task-list-rows`).
pub const STACK_KEY: &str = "task-list";

fn picker_lens<S: TasksHost>(s: &mut S) -> &mut MenuState {
    let l = &mut s.tasks().list;
    let k = l.picker_key();
    l.menus.picker.adopt(k)
}

fn bulk_lens<S: TasksHost>(s: &mut S) -> &mut MenuState {
    let l = &mut s.tasks().list;
    let k = l.bulk_menu_key();
    l.menus.bulk.adopt(k)
}

fn move_all_lens<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut s.tasks().list.menus.move_all
}

fn late_move_lens<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut s.tasks().list.menus.late_move
}

/// What one view pass hands every virtual row: the items and the lines' context are the List's
/// own (shared, worked out with the rows), the rest is small.
struct Rows {
    items: Rc<Vec<Item>>,
    row: RowCx,
    lines: LinesCx,
    editing: Option<(String, TextEdit)>,
    /// The late row's id and whether it offers Break down.
    late: Option<(String, bool)>,
    mark: Option<(String, DragMark)>,
}

/// Everything a task row draws from, hashed as its memo's version: a row builds again only when
/// one of these changes (its facts, where it sits, the List's context for it, its editor, its
/// fixes, a drag's mark on it, the appearance). Handlers in it capture the task's id, never the
/// row's index.
#[derive(Hash)]
struct RowVersion<'a> {
    facts: &'a RowFacts,
    depth: u8,
    parent: Option<bool>,
    cx: (RowColumns, bool, u32, bool, bool, Option<Picker>),
    editing: Option<&'a TextEdit>,
    late: Option<bool>,
    mark: Option<String>,
    theme: u64,
}

/// One virtual row: a line, the row being renamed, or a task row in its hover box (`row-hover`),
/// measured for the drag and the row menu, a subtask indented (`pl-6`). A task row is a memo
/// keyed by its task (`RowVersion`).
fn build_row<S: TasksHost>(r: &Rows, i: usize) -> El {
    let Some(item) = r.items.get(i) else {
        return rune::el();
    };
    let Item::Task {
        facts,
        depth,
        parent,
    } = item
    else {
        let el = line::<S>(item, &r.lines).unwrap_or_else(rune::el);
        return match item {
            Item::Header { key, .. } => measured::<S>(el, format!("h:{key}")),
            _ => el,
        };
    };
    let id = facts.id.as_str();
    let editing = r.editing.as_ref().filter(|(eid, _)| eid == id);
    let late = r
        .late
        .as_ref()
        .filter(|(lid, _)| lid == id)
        .map(|(_, bd)| *bd);
    let mark = r.mark.as_ref().filter(|(mid, _)| mid == id).map(|(_, m)| m);
    let version = RowVersion {
        facts,
        depth: *depth,
        parent: *parent,
        cx: r.row.version_of(id),
        editing: editing.map(|(_, e)| e),
        late,
        mark: mark.map(|m| format!("{m:?}")),
        theme: theme::epoch(),
    };
    // The memo's id is the row's own key (Rune keys the cached root by it).
    rune::memo(format!("row-hover-{id}"), version, || {
        let mut body = match editing {
            Some((_, edit)) => task_row_editing_view::<S>(id, edit),
            None => {
                let fixes = late.map(|bd| late_fixes_view::<S>(id, bd));
                task_row::<S>(facts, *parent, &r.row, fixes, usize::from(*depth))
            }
        };
        if let Some(m) = mark {
            body = body.child(super::drag::drag_mark_el(m));
        }
        // The row's own hover group (`Row`) reveals its Focus mark: hover is paint only, never
        // state, so a pointer resting on the list while it scrolls runs no view.
        let mut wrap = rune::col()
            .key(format!("row-hover-{id}"))
            .w_full()
            .child(body);
        if *depth > 0 {
            wrap = wrap.pl(sp(6.));
        }
        row_drag::<S>(measured::<S>(wrap, id.to_string()), id.to_string())
    })
}

/// Feeds a row's key (`Item::key`) to the hasher without building the string.
fn hash_key(item: &Item, h: &mut DefaultHasher) {
    match item {
        Item::Header { key, .. } => (0u8, key.as_str()).hash(h),
        Item::Task { facts, .. } => (1u8, facts.id.as_str()).hash(h),
        Item::Backlog { key, .. } => (2u8, key.as_str()).hash(h),
        Item::End { key } => (3u8, key.as_str()).hash(h),
        Item::AddSection => 4u8.hash(h),
        Item::Completed { .. } => 5u8.hash(h),
    }
}

impl ListState {
    /// What the virtual list reads beside the items, worked out once per layout of the rows
    /// (never per view pass): the header rows that stick, a fingerprint of the rows' keys (the
    /// virtual rows' version, bumped when rows are reordered, filtered or replaced), the lines'
    /// context, and whether the chevron's gutter shows.
    pub(super) fn index_rows(&mut self, ctx: &Ctx) {
        let mut h = DefaultHasher::new();
        let mut sticky = Vec::new();
        for (i, item) in self.items.iter().enumerate() {
            if matches!(item, Item::Header { .. }) {
                sticky.push(i);
            }
            hash_key(item, &mut h);
        }
        self.items.len().hash(&mut h);
        self.sticky = sticky;
        self.rows_version = h.finish();
        self.expand_slot = !self.children.values().all(|k| k.is_empty());
        self.lines = LinesCx::build(self, ctx);
    }
}

fn rows_view<S: TasksHost>(t: &TasksUi) -> El {
    let l = &t.list;
    let reveal = l.scroll_target().map(|(id, _)| id.to_string());
    let late = t.ctx.cursor.as_deref().and_then(|c| {
        l.late_fixes(c, &t.ctx)
            .map(|fx| (c.to_string(), fx.break_down))
    });
    let rows = Rc::new(Rows {
        items: l.items.clone(),
        row: RowCx::of(t),
        lines: l.lines.clone(),
        editing: l.editing.clone(),
        late,
        mark: l.drag_mark(),
    });
    let count = rows.items.len();
    let (k, b, h) = (rows.clone(), rows.clone(), rows);
    let row_h = theme::px(Token::RowH);
    let stack = VirtualStack::<S>::new(
        STACK_KEY,
        count,
        row_h,
        move |_: &S, i| Cow::Owned(k.items.get(i).map(Item::key).unwrap_or_default()),
        move |_: &S, i| build_row::<S>(&b, i),
    )
    .heights(
        move |_: &S, i| match h.items.get(i) {
            Some(Item::End { .. }) => Some(sp(1.)),
            _ => None,
        },
        Some(0),
    )
    .version(l.rows_version)
    .overscan(OVERSCAN.0, OVERSCAN.1)
    .sticky(l.sticky.clone())
    .reveal(reveal)
    .drag_auto_scroll(true)
    .overlay_bar()
    .build();
    // Each place is its own page on the web, so it opens at its top: keying the pane by place
    // gives a new place a fresh scroll viewport instead of the last place's offset.
    rune::col()
        .key(format!("task-list-place-{}", l.place()))
        .w_full()
        .h_full()
        .min_h(0.0)
        .child(stack)
}

/// The floating surfaces the rows open: the row's picker (Status, Project, Schedule) or due
/// panel, Upcoming's Move all, a late row's Move, ⇧S's status menu.
fn row_overlays<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) {
    let l = &t.list;
    match l.picker() {
        Some((Picker::Due, id)) => {
            if let Some(task) = l.task_of(id) {
                let _ = Popover::<S>::new(DUE_ANCHOR, rune::el())
                    .open(true)
                    .padding(0.0)
                    // `w-auto`, `align="end"` (task-row-cells.tsx): the month sets the width.
                    .align(Align::End)
                    .surface_key("due-panel-surface")
                    .content(crate::date_pickers::due_panel_view::<S>(t, task))
                    .on_open_change(|s: &mut S, open| {
                        if !open {
                            s.tasks().list.close_picker();
                        }
                    })
                    .build(ov);
            }
        }
        Some(_) => {
            let key = l.picker_key();
            if let (Some(state), Some(c)) = (
                l.menus.picker.shown(key.as_deref()),
                l.picker_choices(&t.ctx),
            ) {
                let model = menu_model::<S>(&c, |t| t.list.close_picker());
                // Hangs from the row's `row-picker-anchor` (`row::PICKER_ANCHOR`).
                let _ =
                    DropdownMenu::new("row-picker", rune::el(), model, &state, picker_lens::<S>)
                        .build(ov);
            }
        }
        None => {}
    }
    if l.menus.move_all.is_open() {
        let model = menu_model::<S>(&super::move_all_choices(), |t| {
            t.list.menus.move_all.close()
        });
        let id = MOVE_ALL_ANCHOR.trim_end_matches("-anchor");
        let _ = DropdownMenu::new(id, rune::el(), model, &l.menus.move_all, move_all_lens::<S>)
            .build(ov);
    }
    if l.menus.late_move.is_open() {
        if let Some(fx) = t
            .ctx
            .cursor
            .as_deref()
            .and_then(|c| l.late_fixes(c, &t.ctx))
        {
            let model = menu_model::<S>(&fx.move_choices, |t| t.list.menus.late_move.close());
            let id = LATE_MOVE_ANCHOR.trim_end_matches("-anchor");
            let _ = DropdownMenu::new(
                id,
                rune::el(),
                model,
                &l.menus.late_move,
                late_move_lens::<S>,
            )
            .build(ov);
        }
    }
    let key = l.bulk_menu_key();
    if let Some(state) = l.menus.bulk.shown(key.as_deref()) {
        let model = menu_model::<S>(&l.bulk_status_choices(), |t| {
            t.list.bulk_status_open = false
        });
        let id = BULK_ANCHOR.trim_end_matches("-anchor");
        let _ = DropdownMenu::new(id, rune::el(), model, &state, bulk_lens::<S>).build(ov);
    }
}

/// The List's key handler: stale menus settle, then the Tasks keys (`keys::LIST_SCOPES`).
fn list_keys<S: TasksHost>() -> impl Fn(&mut S, &KeyEvent, &mut Tx) -> bool + 'static {
    let keys = on_key::<S>(keys::LIST_SCOPES);
    move |s: &mut S, ev: &KeyEvent, tx: &mut Tx| {
        s.tasks().list.settle_menus();
        keys(s, ev, tx)
    }
}

/// Draws the List: the view header, the Inbox's note and triage, the bulk menu, the inline
/// capture, the truncation strip, then the body (skeleton, no match, empty, or the rows over one
/// row menu), and the drag overlay. Floating surfaces go to `ov`.
pub fn list_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    let l = &t.list;
    let body_kind = l.body(&t.ctx);
    // A little room above the first row (`pt-1` around the rows only), so an insertion line on its
    // top edge isn't clipped; the empty states start at the top.
    let rows_pad = if matches!(body_kind, ListBody::Rows) {
        sp(1.)
    } else {
        0.0
    };
    let body = match body_kind {
        ListBody::Skeleton => states::skeleton_view::<S>(t),
        ListBody::NoMatch { hidden, filters } => states::no_match_view::<S>(t, hidden, filters),
        ListBody::Empty {
            title,
            capture,
            add_section,
        } => states::empty_scope_view::<S>(t, &title, capture, add_section),
        ListBody::Rows => row_menu_view::<S>(t, rows_view::<S>(t), ov),
    };
    let note = l.note().map(|n| {
        rune::row()
            .key("list-note")
            .label(n)
            .px(sp(2.5))
            .pb(sp(1.5))
            .child(text::styled(
                n,
                text::font(Family::Sans, Token::TextXs, Token::FontWeightRegular),
                Token::MutedForeground,
            ))
    });
    let triage = inbox_triage_view::<S>(t, ov);
    let header = crate::root::header_region::<S>(t, ov);
    row_overlays::<S>(t, ov);
    drag_overlay_view::<S>(t, ov);
    let bulk = l
        .bulk_status_open
        .then(|| rune::row().key(BULK_ANCHOR).w_full().h(0.0));
    rune::col()
        .key(LIST_KEY)
        .label("Tasks")
        .w_full()
        .h_full()
        .min_h(0.0)
        .focusable(true)
        .on_key(list_keys::<S>())
        .children(triage)
        .child(header)
        .children(note)
        .children(bulk)
        .children(capture_bar_view::<S>(t))
        .child(states::truncation_strip_view::<S>(
            t,
            &t.ctx.snapshot.truncated,
        ))
        .child(measured::<S>(
            rune::col()
                .key("task-list-body")
                .w_full()
                .grow(1.0)
                .min_h(0.0)
                .pt(rows_pad)
                .child(body),
            LIST_KEY.to_string(),
        ))
}
