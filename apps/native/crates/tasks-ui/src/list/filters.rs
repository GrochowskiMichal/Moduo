//! The List's filters and search (`use-tasks-filters.tsx`, `task-search-field.tsx`, NT-30; old
//! `list_filters.rs`): the search field (/), the Filter menu (F) over the dimensions with fixed
//! values, the no-match state's Clear filters, and a server search whenever the device copy
//! doesn't hold everything (`ServerSearch`, answered by `Reply::ServerMatches`).

use moduo_tasks_core::filters::{toggle_filter_value, TaskFilterDimension, NONE_VALUE};
use std::marker::PhantomData;

use moduo_tokens::Token;
use moduo_ui::primitives::{
    Align, Button, ButtonSize, ButtonVariant, FilterMenu, FilterMenuDimension, FilterMenuOption,
    FilterMenuState, Overlays, Popover,
};
use moduo_ui::rune::{self, El, TextEdit, Tx};
use moduo_ui::{sp, IconName};

use super::draw::{filled_shell, lo_tx, EditField};
use super::{ListState, LIST_KEY, SEARCH_KEY};
use crate::host::TasksHost;
use crate::intent::TasksIntent;
use crate::ui::{Ctx, Out, TasksUi};

/// One dimension of the Filter menu (`FilterMenuDimension`): its id, label, icon and values.
#[derive(Clone, Debug, PartialEq)]
pub struct FilterDim {
    pub id: String,
    pub label: String,
    pub icon: IconName,
    /// (value, label), in order.
    pub options: Vec<(String, String)>,
}

impl ListState {
    /// The server's matches for a query: shown while it is still the query.
    pub fn set_server_matches(&mut self, query: &str, ids: Vec<String>, ctx: &Ctx) {
        self.server_matches = (query.to_string(), ids.into_iter().collect());
        self.rebuild(ctx);
    }

    /// The search now.
    pub fn query(&self) -> &str {
        &self.query
    }

    /// The search field's draft changed (its `on_edit`).
    pub fn search_changed(&mut self, ctx: &Ctx, out: &mut Out) {
        let q = self.search.text.clone();
        self.apply_query(q, ctx, out);
    }

    /// Search for `q` (typed, or put there by a test or a link).
    pub fn set_query(&mut self, q: &str, ctx: &Ctx, out: &mut Out) {
        self.search.replace_text(q);
        self.search_open = true;
        self.apply_query(q.to_string(), ctx, out);
    }

    fn apply_query(&mut self, q: String, ctx: &Ctx, out: &mut Out) {
        if q == self.query {
            return;
        }
        self.query = q.clone();
        self.rebuild(ctx);
        // The copy alone is enough only when everything is loaded and nothing was cut.
        let partial = !ctx.snapshot.rest_loaded || !ctx.snapshot.truncated.is_empty();
        if partial && !q.trim().is_empty() {
            out.push(TasksIntent::ServerSearch(q));
        }
    }

    /// Esc in the search field: an empty field closes; focus goes back to the List.
    pub fn search_cancel(&mut self, out: &mut Out) {
        if self.query.is_empty() {
            self.search_open = false;
        }
        out.focus(LIST_KEY);
    }

    /// / or the search button: the field opens and takes focus.
    pub fn focus_search(&mut self, out: &mut Out) {
        self.search_open = true;
        out.focus(SEARCH_KEY);
    }

    /// F or the Filter trigger: the menu opens on its dimensions.
    pub fn open_filter(&mut self) {
        if !self.filter_open {
            self.menus.filter.reset();
        }
        self.filter_open = true;
    }

    pub fn close_filter(&mut self) {
        self.filter_open = false;
    }

    /// The Filter in force, as a view stores it (`{dimension, operator, values}` each).
    pub fn filters_json(&self) -> Vec<serde_json::Value> {
        self.filters.iter().map(|c| c.to_json()).collect()
    }

    /// How many conditions are on (the trigger's name says "Filter, 2 active").
    pub fn filter_count(&self) -> usize {
        self.filters.len()
    }

    /// The trigger's accessible name.
    pub fn filter_name(&self) -> String {
        if self.filters.is_empty() {
            "Filter".to_string()
        } else {
            format!("Filter, {} active", self.filters.len())
        }
    }

    /// A saved view's Filter put on the page (opening it, Reset).
    pub fn set_filters_json(&mut self, filters: &[serde_json::Value], ctx: &Ctx) {
        let raw = serde_json::Value::Array(filters.to_vec());
        let next = moduo_tasks_core::filters::sanitize_task_filters(&raw);
        // A view handing over the Filter the List already has (every pick does) changes nothing.
        if *self.filters == next {
            return;
        }
        *self.filters = next;
        self.rebuild(ctx);
    }

    /// The no-match state's "Clear filters": no conditions, no search.
    pub fn clear_filters(&mut self, ctx: &Ctx) {
        self.filters.clear();
        self.query.clear();
        self.search = TextEdit::default();
        self.rebuild(ctx);
    }

    /// A value picked or unpicked in the Filter menu (`dim` is the dimension's id).
    pub fn toggle_filter(&mut self, dim: &str, value: &str, ctx: &Ctx) {
        let Some(dim) = TaskFilterDimension::parse(dim) else {
            return;
        };
        *self.filters = toggle_filter_value(&self.filters, dim, value);
        self.rebuild(ctx);
    }

    /// The picked values, as (dimension id, value).
    pub fn filter_picked(&self) -> Vec<(String, String)> {
        self.filters
            .iter()
            .flat_map(|c| {
                c.values
                    .iter()
                    .map(|v| (c.dimension.as_str().to_string(), v.clone()))
                    .collect::<Vec<_>>()
            })
            .collect()
    }

    /// The dimensions the menu offers (`useTaskFilterDimensions`), each with its icon and values.
    pub fn filter_dimensions(&self, ctx: &Ctx) -> Vec<FilterDim> {
        let s = &ctx.snapshot;
        let opt = |value: &str, label: &str| (value.to_string(), label.to_string());
        let people = || {
            let mut p: Vec<_> = ctx.people.iter().collect();
            p.sort_by(|a, b| a.1.cmp(b.1));
            p.into_iter()
                .map(|(id, name)| opt(id, name))
                .collect::<Vec<_>>()
        };
        let levels = || {
            vec![
                opt("high", "High"),
                opt("medium", "Medium"),
                opt("low", "Low"),
                opt(NONE_VALUE, "None"),
            ]
        };
        TaskFilterDimension::ALL
            .iter()
            .filter(|d| **d != TaskFilterDimension::Team || !s.teams.is_empty())
            .map(|&d| {
                use TaskFilterDimension as D;
                let (icon, options) = match d {
                    D::Project => (
                        IconName::FolderKanban,
                        s.buckets
                            .iter()
                            .filter(|b| !b.is_system)
                            .map(|b| opt(&b.id, &b.name))
                            .collect(),
                    ),
                    D::Assignee => (IconName::User, {
                        let mut v = people();
                        v.push(opt(NONE_VALUE, "Unassigned"));
                        v
                    }),
                    D::Team => (IconName::Users, Vec::new()),
                    D::Creator => (IconName::UserPen, people()),
                    D::Tag => (IconName::Tag, {
                        let mut v: Vec<_> = s.tags.iter().map(|t| opt(&t.id, &t.name)).collect();
                        v.push(opt(NONE_VALUE, "No tag"));
                        v
                    }),
                    D::Status => {
                        use moduo_tasks_core::statuses::StatusKey as K;
                        let keys = [K::Backlog, K::Todo, K::InProgress, K::Done, K::Archived];
                        (
                            IconName::CircleDot,
                            keys.iter().map(|k| opt(k.as_str(), k.label())).collect(),
                        )
                    }
                    D::Completed => (
                        IconName::CalendarCheck,
                        vec![
                            opt("today", "Today"),
                            opt("week", "This week"),
                            opt("last_week", "Last week"),
                            opt("month", "This month"),
                            opt(NONE_VALUE, "Not completed"),
                        ],
                    ),
                    D::Priority => (IconName::Flag, levels()),
                    D::Energy => (IconName::Zap, levels()),
                    D::Due => (
                        IconName::CalendarDays,
                        vec![
                            opt("today", "Today"),
                            opt("week", "This week"),
                            opt("earlier", "Earlier"),
                            opt(NONE_VALUE, "No due date"),
                        ],
                    ),
                    D::Scheduled => (
                        IconName::Clock,
                        vec![
                            opt("today", "Today"),
                            opt("week", "This week"),
                            opt("drifted", "Drifted"),
                            opt(NONE_VALUE, "Not scheduled"),
                        ],
                    ),
                    D::Waiting => (
                        IconName::Hourglass,
                        vec![opt("any", "Anything"), opt(NONE_VALUE, "Not waiting")],
                    ),
                    other => (
                        match other {
                            D::Queued => IconName::ListChecks,
                            D::Blocked => IconName::CircleDashed,
                            D::Recurring => IconName::Repeat,
                            D::Subtasks => IconName::ListTree,
                            _ => IconName::Paperclip,
                        },
                        vec![opt("yes", "Yes"), opt("no", "No")],
                    ),
                };
                FilterDim {
                    id: d.as_str().into(),
                    label: d.label().into(),
                    icon,
                    options,
                }
            })
            .collect()
    }
}

/// Draws search: a square ghost icon until it opens (the button or /), then the field, which
/// stays while it holds a query (`task-search-field.tsx`).
pub fn search_view<S: TasksHost>(t: &TasksUi) -> El {
    let l = &t.list;
    if l.search_open || !l.query.is_empty() {
        let field = EditField::<S> {
            key: SEARCH_KEY,
            access: |t| &mut t.list.search,
            placeholder: "Search",
            submit: |_| {},
            cancel: |t| t.list.search_cancel(&mut t.out),
            change: Some(|t| t.list.search_changed(&t.ctx, &mut t.out)),
            blur: None,
            _s: PhantomData,
        }
        .build(&l.search, Token::TextSm);
        return rune::row()
            .key("task-search")
            .w(sp(56.))
            .shrink()
            .child(filled_shell(SEARCH_KEY, field, l.search.focused));
    }
    rune::row()
        .key("task-search")
        // `text-muted-foreground hover:text-foreground` (TaskSearchField).
        .child(
            Button::icon_only(IconName::Search, "Search")
                .size(ButtonSize::IconSm)
                .quiet(true)
                .key("view-search")
                .build(),
        )
        .on_press_tx(lo_tx::<S>(|t| t.list.focus_search(&mut t.out)))
}

fn filter_lens<S: TasksHost>(s: &mut S) -> &mut FilterMenuState {
    &mut s.tasks().list.menus.filter
}

/// Draws the Filter trigger (`FilterButton`: ListFilter and "Filter", the icon alone in a narrow
/// header) and its `FilterMenu` (`w-64`, a "Filter…" field over the dimensions) under it.
pub fn filter_menu_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    let l = &t.list;
    let compact = super::header_compact(t);
    let trigger = if compact {
        Button::icon_only(IconName::ListFilter, l.filter_name()).size(ButtonSize::IconSm)
    } else {
        Button::new("Filter")
            .leading(IconName::ListFilter)
            .variant(ButtonVariant::Ghost)
            .size(ButtonSize::Sm)
            .compact(true)
            .name(l.filter_name())
    }
    .key("filter-trigger")
    .build();
    let mut p = Popover::<S>::new("filter-menu", trigger)
        .align(Align::Start)
        .padding(0.0)
        .width(sp(64.))
        .surface_key("filter-menu-panel")
        .fill_when_open()
        .open(l.filter_open)
        .on_open_change(|s: &mut S, open| {
            let l = &mut s.tasks().list;
            if open {
                l.open_filter();
            } else {
                l.close_filter();
            }
        });
    if l.filter_open {
        let dims = l
            .filter_dimensions(&t.ctx)
            .into_iter()
            .map(|d| FilterMenuDimension {
                id: d.id,
                label: d.label,
                icon: Some(d.icon),
                options: d
                    .options
                    .into_iter()
                    .map(|(value, label)| FilterMenuOption { value, label })
                    .collect(),
            })
            .collect();
        p = p.content(
            FilterMenu::new("filter-menu", &l.menus.filter, filter_lens::<S>)
                .dimensions(dims)
                .picked(l.filter_picked())
                .on_toggle(|s: &mut S, dim: &str, value: &str, tx: &mut Tx| {
                    let (dim, value) = (dim.to_string(), value.to_string());
                    lo_tx::<S>(move |t| t.list.toggle_filter(&dim, &value, &t.ctx))(s, tx)
                })
                .build(),
        );
    }
    p.build(ov)
}
