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
use moduo_ui::rune::{self, El, TextEdit};
use serde_json::Value;

use crate::choices::{Choice, Choices};
use crate::host::TasksHost;
use crate::intent::{TasksIntent, ViewIntent};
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
            display: ctx.display.clone(),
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
                    .map_or_else(|| ctx.selection.clone(), view_place);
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
            place: ctx.place.clone(),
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
                self.before_view = Some((ctx.place.clone(), ctx.display.clone()));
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
            None => (ctx.place.clone(), None),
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
        t.ctx.display = t.list.display();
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

/// The rail's view rows (`NavRow`s with no glyph, so names line up with the projects').
pub fn view_rows_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `saved_views.rs` `rail_rows`).
    rune::text("view rows")
}

/// Under the view rows: the new view's name field, and Save changes / Reset for a changed view.
pub fn saved_views_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `saved_views.rs` `Render for SavedViews`).
    rune::text("saved_views")
}
