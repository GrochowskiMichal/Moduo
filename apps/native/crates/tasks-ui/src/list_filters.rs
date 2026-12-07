//! The List's filters and search (`use-tasks-filters.tsx`, `task-search-field.tsx`, NT-30): the
//! search field (/), the filter menu (F) over the dimensions with fixed values, the no-match state's
//! Clear filters, and a server search whenever the device copy doesn't hold everything.

use std::rc::Rc;

use moduo_tasks_core::filters::{toggle_filter_value, TaskFilterDimension, NONE_VALUE};
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Context, Window};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{
    Align, FilterMenu, FilterMenuDimension, FilterMenuOption, Popover, TextField, TextFieldEvent,
};
use moduo_ui::space::sp;

use super::TaskList;

impl TaskList {
    /// Where a search is asked of the server (the copy doesn't hold everything).
    pub fn on_server_search(&mut self, f: impl Fn(String, &mut Window, &mut App) + 'static) {
        self.on_server_search = Some(Rc::new(f));
    }

    /// The server's matches for a query: shown when it is still the query.
    pub fn set_server_matches(&mut self, query: &str, ids: Vec<String>, cx: &mut Context<Self>) {
        self.server_matches = (query.to_string(), ids.into_iter().collect());
        self.rebuild();
        cx.notify();
    }

    pub(super) fn ensure_search_field(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.search_field.is_some() {
            return;
        }
        let field =
            cx.new(|cx| TextField::single_line("task-search", window, cx).placeholder("Search"));
        let sub = cx.subscribe_in(&field, window, |l, _, e: &TextFieldEvent, w, cx| match e {
            TextFieldEvent::Change(q) => l.set_query(q.to_string(), w, cx),
            TextFieldEvent::Cancel => {
                if l.query.is_empty() {
                    l.search_open = false;
                }
                let h = l.focus_handle(cx);
                h.focus(w, cx);
            }
            TextFieldEvent::Commit(_) => {}
        });
        self.search_field = Some((field, sub));
    }

    fn set_query(&mut self, q: String, window: &mut Window, cx: &mut Context<Self>) {
        self.query = q.clone();
        self.rebuild();
        // The copy alone is enough only when everything is loaded and nothing was cut.
        let partial = !self.snapshot.rest_loaded || !self.snapshot.truncated.is_empty();
        if partial && !q.trim().is_empty() {
            if let Some(f) = self.on_server_search.clone() {
                window.defer(cx, move |w, cx| f(q, w, cx));
            }
        }
        cx.notify();
    }

    pub(super) fn focus_search(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.ensure_search_field(window, cx);
        self.search_open = true;
        if let Some((field, _)) = &self.search_field {
            let h = field.read(cx).focus_handle(cx);
            h.focus(window, cx);
        }
    }

    /// The Filter in force, as a view stores it (`{dimension, operator, values}` each).
    pub fn filters_json(&self) -> Vec<serde_json::Value> {
        self.filters.iter().map(|c| c.to_json()).collect()
    }

    /// A saved view's Filter put on the page (opening it, Reset).
    pub fn set_filters_json(&mut self, filters: &[serde_json::Value], cx: &mut Context<Self>) {
        let raw = serde_json::Value::Array(filters.to_vec());
        self.filters = moduo_tasks_core::filters::sanitize_task_filters(&raw);
        self.rebuild();
        cx.notify();
    }

    pub(super) fn clear_filters(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.filters.clear();
        self.query.clear();
        if let Some((field, _)) = &self.search_field {
            let field = field.clone();
            field.update(cx, |f, cx| f.set_value("", window, cx));
        }
        self.rebuild();
        cx.notify();
    }

    fn toggle_filter(&mut self, dim: TaskFilterDimension, value: &str, cx: &mut Context<Self>) {
        self.filters = toggle_filter_value(&self.filters, dim, value);
        self.rebuild();
        cx.notify();
    }

    /// Search (`task-search-field.tsx`): a square ghost icon until it opens (the button or /),
    /// then the field, which stays while it holds a query.
    pub(super) fn search_control(&self, cx: &mut Context<Self>) -> Option<AnyElement> {
        let (field, _) = self.search_field.as_ref()?;
        if self.search_open || !self.query.is_empty() {
            return Some(
                div()
                    .w(moduo_ui::space::sp(56.))
                    .on_mouse_down(moduo_ui::gpui::MouseButton::Left, |_, _, cx| {
                        cx.stop_propagation()
                    })
                    .child(field.clone())
                    .into_any_element(),
            );
        }
        let me = cx.entity().downgrade();
        let button = super::header::ghost_trigger(
            "view-search",
            IconName::Search,
            "Search".into(),
            "Search".into(),
            true,
            Token::MutedForeground,
            cx,
        );
        Some(
            findable(div().id("task-search"))
                .flex_none()
                .on_click(move |_, w, cx| {
                    me.update(cx, |l, cx| {
                        l.focus_search(w, cx);
                        cx.notify();
                    })
                    .ok();
                })
                .child(button)
                .into_any_element(),
        )
    }

    /// The Filter menu's trigger (`FilterButton`): ListFilter and "Filter", the icon alone in a
    /// narrow header; it opens `FilterMenu` (a "Filter…" field over the dimensions) under it.
    pub(super) fn filter_trigger(
        &mut self,
        compact: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let me = cx.entity().downgrade();
        let name = if self.filters.is_empty() {
            "Filter".to_string()
        } else {
            format!("Filter, {} active", self.filters.len())
        };
        if self.filter_panel.is_none() {
            let panel = cx.new(|cx| FilterMenu::new("filter-menu", window, cx));
            let me = me.clone();
            panel.update(cx, |p, _| {
                p.on_toggle(move |dim, value, _, cx| {
                    let (Some(dim), value) = (TaskFilterDimension::parse(dim), value.to_string())
                    else {
                        return;
                    };
                    me.update(cx, |l, cx| l.toggle_filter(dim, &value, cx)).ok();
                })
            });
            self.filter_panel = Some(panel);
        }
        let panel = self.filter_panel.clone().expect("made above");
        let picked = self
            .filters
            .iter()
            .flat_map(|c| {
                c.values
                    .iter()
                    .map(|v| (c.dimension.as_str().to_string(), v.clone()))
                    .collect::<Vec<_>>()
            })
            .collect();
        let dims = self.filter_dimensions();
        panel.update(cx, |p, _| p.set(dims, picked));
        let opened = self.filter_open.clone();
        let trigger = super::header::ghost_trigger(
            "filter-menu-trigger",
            IconName::ListFilter,
            "Filter".into(),
            name.into(),
            compact,
            Token::Foreground,
            cx,
        );
        Popover::new("filter-menu", trigger)
            .fill_when_open()
            .align(Align::Start)
            .padding(sp(0.))
            .width(moduo_ui::space::sp(64.))
            .surface_id("filter-menu-panel")
            .open_on(opened)
            .on_open({
                let panel = panel.clone();
                // Each open starts on the dimension list, the field focused.
                move |w, cx| {
                    panel.update(cx, |p, cx| p.reset(w, cx));
                    let field = panel.read(cx).field_focus(cx);
                    field.focus(w, cx);
                }
            })
            .content(move |_, _| panel.clone().into_any_element())
            .into_any_element()
    }

    /// The dimensions the menu offers (`useTaskFilterDimensions`), each with its icon and values.
    fn filter_dimensions(&self) -> Vec<FilterMenuDimension> {
        let opt = |value: &str, label: &str| FilterMenuOption {
            value: value.into(),
            label: label.into(),
        };
        let people = || {
            let mut p: Vec<_> = self.people.iter().collect();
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
            .filter(|d| **d != TaskFilterDimension::Team || !self.snapshot.teams.is_empty())
            .map(|&d| {
                use TaskFilterDimension as D;
                let (icon, options) = match d {
                    D::Project => (
                        IconName::FolderKanban,
                        self.snapshot
                            .buckets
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
                        let mut v: Vec<_> = self
                            .snapshot
                            .tags
                            .iter()
                            .map(|t| opt(&t.id, &t.name))
                            .collect();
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
                FilterMenuDimension {
                    id: d.as_str().into(),
                    label: d.label().into(),
                    icon: Some(icon),
                    options,
                }
            })
            .collect()
    }
}
