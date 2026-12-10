//! Saved views (NT-44, NT-54; `use-saved-views.tsx`, `saved-view-parts.tsx`; old `saved_views.rs`
//! and the app's `tasks_places.rs`): save the current place's Filter and Display as a view, open,
//! rename, move and delete one, and — when an open view's Filter or Display has moved off what it
//! stores — Save changes or Reset.
//!
//! The traps:
//!   - **`view:<id>` is the selection; the place a view looks at is `view_place`.**
//!   - **A view covers the place's own Display and Filter, and leaving it gives them back**
//!     (`selection_changed`): leaving a place keeps its Filter; opening a view from a place keeps
//!     the place's Display; leaving the view restores both.
//!   - **The List owns the Filter and Display**: a view hands them over with `UiRequest::ApplyView`
//!     ([`apply_pending`]); what compares against the page reads the List's Filter
//!     (`t.list.filters_json()`) and `ctx.display`.

use std::collections::HashMap;

use moduo_tasks_core::display::{RowPreset, TasksDisplay, TasksViewPrefs};
use moduo_tasks_core::views::{
    free_view_name, same_prefs, sidebar_views, view_id_of, view_payload, view_place, view_prefs_of,
    view_selection, TaskView,
};
use moduo_ui::primitives::{Button, ButtonSize, ButtonVariant, MenuState, NavRow, Overlays};
use moduo_ui::rune::{self, El, Key, KeyEvent, TextEdit, Tx};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::{theme, Token};
use serde_json::Value;

use crate::choices::{Choice, Choices};
use crate::host::{on, TasksHost};
use crate::intent::{TasksIntent, ViewIntent};
use crate::rail::draw::{claims, focus_on_mount, row_menus};
use crate::rail::menu_model::menu_model;
use crate::ui::{views_of, Ctx, Out, Surface, TasksUi, UiRequest};

/// The name field being typed in.
#[derive(Clone, Debug)]
pub enum Naming {
    /// A new view's name, under the view rows (`views-name`).
    New(TextEdit),
    /// A view renamed in place (`view-<id>-name`).
    Rename(String, TextEdit),
}

impl Naming {
    /// The field's element key.
    pub fn key(&self) -> String {
        match self {
            Naming::New(_) => "views-name".into(),
            Naming::Rename(id, _) => format!("view-{id}-name"),
        }
    }

    pub fn edit(&self) -> &TextEdit {
        match self {
            Naming::New(e) | Naming::Rename(_, e) => e,
        }
    }
}

/// One view row in the rail (`ViewRow`, `bucket-rail.tsx` :1056).
#[derive(Clone, Debug, PartialEq)]
pub struct ViewRow {
    pub id: String,
    pub name: String,
    /// `view:<id>`.
    pub selection: String,
    /// The rail's highlight.
    pub current: bool,
    /// Yours: it has a menu (Rename, Move up/down, Delete).
    pub mine: bool,
    /// First and last of yours (Move up / Move down disabled).
    pub first: bool,
    pub last: bool,
}

/// The Filter and Display to hand the List (`ApplyView`).
#[derive(Clone, Debug, PartialEq)]
pub struct PendingPrefs {
    pub place: String,
    /// None: keep the List's Display.
    pub display: Option<TasksDisplay>,
    pub filters: Vec<Value>,
}

/// The saved views' state.
#[derive(Default)]
pub struct ViewsState {
    /// The workspace's views, from the snapshot.
    pub views: Vec<TaskView>,
    /// The page's Filter at the last sync (`TasksUi::sync_all` copies the List's), kept per place
    /// when the selection moves.
    pub filters: Vec<Value>,
    pub naming: Option<Naming>,
    /// The selection last settled.
    last_selection: String,
    /// Each place's own Filter, kept while another place or a view shows.
    kept_filters: HashMap<String, Vec<Value>>,
    /// The place and Display a view covered.
    before_view: Option<(String, TasksDisplay)>,
    /// What `apply_pending` hands the List next.
    pub pending: Option<PendingPrefs>,
}

impl ViewsState {
    /// The page's Filter (`filters`: the List's `filters_json()`) and Display now.
    pub fn current(filters: &[Value], ctx: &Ctx) -> TasksViewPrefs {
        TasksViewPrefs {
            display: (*ctx.display).clone(),
            filters: filters.to_vec(),
        }
    }

    /// The open view, when the selection is one.
    pub fn open_view(&self, ctx: &Ctx) -> Option<&TaskView> {
        let id = view_id_of(Some(&ctx.selection))?;
        self.views
            .iter()
            .find(|v| v.id == id && v.deleted_at.is_none())
    }

    /// Whether the open view's Filter or Display moved off what it stores (`filters`: the
    /// List's now).
    pub fn changed(&self, filters: &[Value], ctx: &Ctx) -> bool {
        self.open_view(ctx).is_some_and(|v| {
            !same_prefs(
                &view_prefs_of(v, RowPreset::Standard),
                &Self::current(filters, ctx),
            )
        })
    }

    /// Whether the rail has views to list.
    pub fn has_views(&self, ctx: &Ctx) -> bool {
        !sidebar_views(&self.views, ctx.user()).is_empty()
    }

    /// Whether something waits under the rows: the new view's name field, or Save changes.
    pub fn has_extras(&self, filters: &[Value], ctx: &Ctx) -> bool {
        matches!(self.naming, Some(Naming::New(_))) || self.changed(filters, ctx)
    }

    /// The rail's view rows, yours first.
    pub fn rows(&self, ctx: &Ctx) -> Vec<ViewRow> {
        let me = ctx.user();
        let views = sidebar_views(&self.views, me);
        let mine: Vec<&str> = views
            .iter()
            .filter(|v| me == Some(v.owner_id.as_str()))
            .map(|v| v.id.as_str())
            .collect();
        views
            .iter()
            .map(|v| {
                let index = mine.iter().position(|m| *m == v.id);
                let selection = view_selection(&v.id);
                ViewRow {
                    id: v.id.clone(),
                    name: v.name.clone(),
                    current: ctx.selection == selection,
                    selection,
                    mine: index.is_some(),
                    first: index == Some(0),
                    last: index.is_some_and(|i| i + 1 == mine.len()),
                }
            })
            .collect()
    }

    /// "New view", "Save as view…": the name field opens under the rows.
    pub fn start_naming(&mut self, _ctx: &Ctx, out: &mut Out) {
        let n = Naming::New(TextEdit::new(""));
        out.focus(n.key());
        self.naming = Some(n);
    }

    /// A view's Rename: its name edited in place.
    pub fn start_rename(&mut self, id: &str, _ctx: &Ctx, out: &mut Out) {
        let Some(v) = self.views.iter().find(|v| v.id == id) else {
            return;
        };
        let n = Naming::Rename(id.into(), TextEdit::new(v.name.clone()));
        out.focus(n.key());
        self.naming = Some(n);
    }

    /// Enter in the name field: a new view over the place with its Filter (`filters`, the
    /// List's) and Display (a taken name gets a number), or the view renamed.
    pub fn commit_naming(&mut self, filters: &[Value], ctx: &Ctx, out: &mut Out) {
        let Some(naming) = self.naming.take() else {
            return;
        };
        let name = naming.edit().text.trim().to_string();
        match naming {
            Naming::Rename(id, _) => {
                if !name.is_empty() {
                    out.push(TasksIntent::View(ViewIntent::Rename { id, name }));
                }
            }
            Naming::New(_) => {
                let place = self
                    .open_view(ctx)
                    .map_or_else(|| (*ctx.selection).clone(), view_place);
                let (filters, display) = view_payload(&Self::current(filters, ctx));
                let name = free_view_name(&name, &self.views);
                out.push(TasksIntent::View(ViewIntent::Create {
                    name,
                    place,
                    filters,
                    display,
                }));
            }
        }
    }

    /// Esc in the name field.
    pub fn cancel_naming(&mut self) {
        self.naming = None;
    }

    /// Open a view from the rail: its selection, then its Filter and Display on the page.
    pub fn open(&mut self, selection: &str, _ctx: &Ctx, out: &mut Out) {
        out.request(UiRequest::Pick(selection.to_string()));
        let id = view_id_of(Some(selection));
        let Some(v) = self.views.iter().find(|v| Some(&v.id) == id.as_ref()) else {
            return;
        };
        let prefs = view_prefs_of(v, RowPreset::Standard);
        self.pending = Some(PendingPrefs {
            place: view_place(v),
            display: Some(prefs.display),
            filters: prefs.filters,
        });
        out.request(UiRequest::ApplyView);
    }

    /// Save changes: the open view stores the page's Filter (`filters`, the List's) and Display.
    pub fn save_changes(&mut self, filters: &[Value], ctx: &Ctx, out: &mut Out) {
        if let Some(v) = self.open_view(ctx) {
            let (filters, display) = view_payload(&Self::current(filters, ctx));
            out.push(TasksIntent::View(ViewIntent::Update {
                id: v.id.clone(),
                filters,
                display,
            }));
        }
    }

    /// Reset: the page's Filter and Display back to what the view stores.
    pub fn reset(&mut self, ctx: &Ctx, out: &mut Out) {
        let Some(v) = self.open_view(ctx) else { return };
        let prefs = view_prefs_of(v, RowPreset::Standard);
        self.pending = Some(PendingPrefs {
            place: (*ctx.place).clone(),
            display: Some(prefs.display),
            filters: prefs.filters,
        });
        out.request(UiRequest::ApplyView);
    }

    /// The selection moved (old `Places::selection_changed`): leaving a place keeps its Filter;
    /// leaving a view gives the place back its own Display and Filter.
    fn selection_changed(&mut self, ctx: &Ctx, out: &mut Out) {
        let selection = ctx.selection.as_str();
        if selection == self.last_selection {
            return;
        }
        let prev = std::mem::replace(&mut self.last_selection, selection.to_string());
        let was_view = prev.starts_with("view:");
        if !was_view && !prev.is_empty() {
            self.kept_filters.insert(prev.clone(), self.filters.clone());
        }
        if selection.starts_with("view:") {
            if !was_view {
                self.before_view = Some(((*ctx.place).clone(), (*ctx.display).clone()));
            }
            return;
        }
        let covered = self.before_view.take();
        let filters = self
            .kept_filters
            .get(selection)
            .cloned()
            .unwrap_or_default();
        if prev.is_empty() && covered.is_none() && filters == self.filters {
            return;
        }
        let (place, display) = match covered {
            Some((p, d)) => (p, Some(d)),
            None => ((*ctx.place).clone(), None),
        };
        self.pending = Some(PendingPrefs {
            place,
            display,
            filters,
        });
        out.request(UiRequest::ApplyView);
    }
}

impl Surface for ViewsState {
    fn stale(&self, ctx: &Ctx) -> bool {
        *ctx.selection != self.last_selection || views_of(&ctx.snapshot) != self.views
    }

    fn sync(&mut self, ctx: &Ctx, out: &mut Out) {
        self.views = views_of(&ctx.snapshot);
        if let Some(Naming::Rename(id, _)) = &self.naming {
            if !self
                .views
                .iter()
                .any(|v| &v.id == id && v.deleted_at.is_none())
            {
                self.naming = None;
            }
        }
        self.selection_changed(ctx, out);
    }
}

/// Hands the List the Filter and Display a view asked for (`UiRequest::ApplyView`).
pub fn apply_pending(t: &mut TasksUi) {
    let Some(p) = t.views.pending.take() else {
        return;
    };
    if let Some(d) = p.display {
        t.list.set_display(&p.place, d, &t.ctx, &mut t.out);
        crate::ui::put(&mut t.ctx.display, t.list.display());
    }
    t.list.set_filters_json(&p.filters, &t.ctx);
    t.views.filters = p.filters;
}

/// A view row's menu (yours only): Rename, Move up, Move down, Delete view.
pub fn view_menu(row: &ViewRow) -> Choices {
    let id = row.id.clone();
    let rid = id.clone();
    let view = |intent| TasksIntent::View(intent);
    Choices::new(vec![
        Choice::action(format!("view-{id}-rename"), "Rename")
            .after_close()
            .ui(move |t| t.views.start_rename(&rid, &t.ctx, &mut t.out)),
        Choice::action(format!("view-{id}-up"), "Move up")
            .disabled(row.first)
            .out(view(ViewIntent::Move {
                id: id.clone(),
                up: true,
            })),
        Choice::action(format!("view-{id}-down"), "Move down")
            .disabled(row.last)
            .out(view(ViewIntent::Move {
                id: id.clone(),
                up: false,
            })),
        Choice::separator(),
        Choice::action(format!("view-{id}-delete"), "Delete view")
            .destructive()
            .out(view(ViewIntent::Delete { id })),
    ])
}

/// The rail's view rows (`NavRow`s with no glyph, so names line up with the projects'): a press
/// opens the view; yours carry the ⋯ and right-press menu ([`view_menu`]) and rename in place.
pub fn view_rows_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    let closed = MenuState::default();
    let mut col = rune::col().key("views-rows").w_full().gap(sp(0.25));
    for row in t.views.rows(&t.ctx) {
        if let Some(Naming::Rename(id, edit)) = &t.views.naming {
            if *id == row.id {
                col = col.child(name_row::<S>(&format!("view-{id}-name"), edit, ""));
                continue;
            }
        }
        let key = format!("view-{}", row.id);
        let selection = row.selection.clone();
        let mut nav = NavRow::<S>::new(key.clone(), row.name.clone())
            .icon(rune::el())
            .current(row.current)
            .on_select(on::<S>(move |t| {
                t.views.open(&selection, &t.ctx, &mut t.out)
            }));
        if row.mine {
            let (more, context) = row_menus(&t.rail, &key, &closed);
            nav = nav.menu(
                menu_model::<S>(&view_menu(&row)),
                (more, more_lens::<S>),
                (context, context_lens::<S>),
            );
        }
        let el = rune::col().w_full().child(nav.build(ov));
        col = col.child(if row.mine { claims::<S>(el, key) } else { el });
    }
    col
}

fn more_lens<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut s.tasks().rail.more
}

fn context_lens<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut s.tasks().rail.context
}

/// Where the name field writes: the draft, else the rail's spare (a key after it closed).
fn naming_edit(t: &mut TasksUi) -> &mut TextEdit {
    match t.views.naming.as_mut() {
        Some(Naming::New(e) | Naming::Rename(_, e)) => e,
        None => &mut t.rail.spare,
    }
}

/// The name field on a rail row's height and type, ringed while edited: Enter or leaving it
/// commits, Esc cancels.
fn name_row<S: TasksHost>(key: &str, edit: &TextEdit, placeholder: &str) -> El {
    let fg = theme::c(Token::Foreground);
    let commit = |t: &mut TasksUi| {
        let filters = t.list.filters_json();
        t.views.commit_naming(&filters, &t.ctx, &mut t.out);
    };
    // Leaving the field commits only a changed draft (`TextField`'s blur), else it stays open.
    let blur = on::<S>(move |t| {
        let changed = match &t.views.naming {
            Some(Naming::New(e)) => !e.text.trim().is_empty(),
            Some(Naming::Rename(id, e)) => t
                .views
                .views
                .iter()
                .any(|v| &v.id == id && v.name != e.text.trim()),
            None => false,
        };
        if changed {
            commit(t);
        }
    });
    let (submit, esc) = (on::<S>(commit), on::<S>(|t| t.views.cancel_naming()));
    let mut input = rune::text_input(
        edit,
        text::font(Family::Display, Token::TextBase, Token::FontWeightMedium),
    )
    .key(key.to_string())
    .single_line()
    .grow(1.0)
    .min_w(0.0)
    .color(fg)
    .caret(theme::caret(fg), theme::c(Token::TextSelection))
    .on_edit(rune::edit_access(|s: &mut S| naming_edit(s.tasks())))
    .on_submit(move |s: &mut S, _: &mut Tx| submit(s))
    .on_input_key(move |s: &mut S, ev: &KeyEvent, _: &mut Tx| {
        if ev.key != Key::Escape {
            return false;
        }
        esc(s);
        true
    })
    .on_focus_change(move |s: &mut S, focused: bool, _: &mut Tx| {
        if !focused {
            blur(s);
        }
    });
    if !placeholder.is_empty() {
        input = input
            .placeholder(placeholder, theme::c(Token::MutedForeground))
            .label(placeholder);
    }
    // A field's 1 px focus edge (`FIELD_EDGE`), not the keyboard's 2 px ring (themes call 22).
    moduo_ui::focus::within_edge(rune::row())
        .key(format!("{key}-row"))
        .w_full()
        .min_w(0.0)
        .h(theme::px(Token::RowH))
        .items_center()
        .pl(sp(2.))
        .pr(sp(1.5))
        .radius(theme::px(Token::RadiusMd))
        .child(focus_on_mount::<S>(input))
}

/// Under the view rows: the new view's name field, and Save changes / Reset for a changed view.
pub fn saved_views_view<S: TasksHost>(t: &TasksUi) -> El {
    let mut root = rune::col().key("saved-views").w_full().gap(sp(1.));
    if let Some(Naming::New(edit)) = &t.views.naming {
        root = root.child(name_row::<S>("views-name", edit, "View name"));
    }
    // The List read untracked: only its filters (a `Tracked` of its own) count for the rail.
    let filters = moduo_ui::rune::Tracked::untracked(&t.list).filters_json();
    if t.views.changed(&filters, &t.ctx) {
        root = root.child(
            rune::row()
                .gap(sp(1.))
                .child(
                    Button::new("Save changes")
                        .key("views-save-changes")
                        .size(ButtonSize::Sm)
                        .on_press(on::<S>(|t| {
                            let filters = t.list.filters_json();
                            t.views.save_changes(&filters, &t.ctx, &mut t.out);
                        }))
                        .build(),
                )
                .child(
                    Button::new("Reset")
                        .key("views-reset")
                        .size(ButtonSize::Sm)
                        .variant(ButtonVariant::Outline)
                        .on_press(on::<S>(|t| t.views.reset(&t.ctx, &mut t.out)))
                        .build(),
                ),
        );
    }
    root
}
