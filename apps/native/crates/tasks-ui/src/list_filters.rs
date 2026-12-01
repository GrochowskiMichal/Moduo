//! The List's filters and search (`use-tasks-filters.tsx`, `task-search-field.tsx`, NT-30): the
//! search field (/), the filter menu (F) over the dimensions with fixed values, the no-match state's
//! Clear filters, and a server search whenever the device copy doesn't hold everything.

use std::rc::Rc;

use moduo_tasks_core::filters::{toggle_filter_value, TaskFilterDimension};
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Context, Window};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{DropdownMenu, MenuItem, MenuModel, TextField, TextFieldEvent};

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
    /// narrow header.
    pub(super) fn filter_trigger(&self, compact: bool, cx: &mut Context<Self>) -> AnyElement {
        let me = cx.entity().downgrade();
        let active = self.filters.clone();
        let name = if active.is_empty() {
            "Filter".to_string()
        } else {
            format!("Filter, {} active", active.len())
        };
        DropdownMenu::new(
            "filter-menu",
            super::header::ghost_trigger(
                "filter-menu-trigger",
                IconName::ListFilter,
                "Filter".into(),
                name.into(),
                compact,
                Token::Foreground,
                cx,
            ),
            move |_, _| {
                let mut items = Vec::new();
                for &dim in TaskFilterDimension::ALL.iter() {
                    let values = dim.fixed_values();
                    if values.is_empty() {
                        continue;
                    }
                    items.push(MenuItem::label(dim.label()));
                    for v in values {
                        let on = active
                            .iter()
                            .any(|c| c.dimension == dim && c.values.iter().any(|x| x == v));
                        let (me, v2) = (me.clone(), v.to_string());
                        items.push(
                            MenuItem::checkbox(
                                format!("filter-{}-{v}", dim.as_str()),
                                v.replace('_', " "),
                                on,
                            )
                            .keep_open()
                            .on_select(move |_, cx| {
                                me.update(cx, |l, cx| l.toggle_filter(dim, &v2, cx)).ok();
                            }),
                        );
                    }
                }
                MenuModel::new(items)
            },
        )
        .toggle_on(self.filter_open.clone())
        .into_any_element()
    }
}
