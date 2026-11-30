//! The rail's saved views (NT-44; `use-saved-views.tsx`, `saved-view-parts.tsx`): save the current place's
//! Filter and Display as a view, open, rename and delete one, and — when an open view's Filter or
//! Display has moved off what it stores — Save changes or Reset.
//!
//! The trap: `view:<id>` is the selection; the place a view looks at is `view_place`.

use std::rc::Rc;

use moduo_tasks_core::display::{RowPreset, TasksViewPrefs};
use moduo_tasks_core::views::{
    free_view_name, same_prefs, sidebar_views, view_id_of, view_payload, view_place, view_prefs_of,
    view_selection, TaskView,
};
use moduo_ui::gpui::{div, prelude::*, App, Context, Entity, SharedString, Subscription, Window};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{Button, IconButton, TextField, TextFieldEvent};
use moduo_ui::space::sp;
use serde_json::Value;

#[derive(Clone, Debug, PartialEq)]
pub enum ViewIntent {
    /// Save as view: over this place ("all", "mine", "upcoming" or a project id).
    Create {
        name: String,
        place: String,
        filters: Value,
        display: Value,
    },
    Open {
        selection: String,
    },
    Update {
        id: String,
        filters: Value,
        display: Value,
    },
    Rename {
        id: String,
        name: String,
    },
    Delete {
        id: String,
    },
    /// Move one of your views a place up (`up`) or down.
    Move {
        id: String,
        up: bool,
    },
    /// Put the page's Filter and Display back to what the view stores.
    Reset {
        prefs: TasksViewPrefs,
    },
}

pub type OnViewIntent = Rc<dyn Fn(ViewIntent, &mut Window, &mut App)>;

/// The field being typed in; its subscription is held only to stay alive.
#[expect(dead_code, reason = "the subscription is held, never read")]
enum Naming {
    New(Entity<TextField>, Subscription),
    Rename(String, Entity<TextField>, Subscription),
}

pub struct SavedViews {
    views: Vec<TaskView>,
    me: Option<String>,
    selection: String,
    current: Option<TasksViewPrefs>,
    naming: Option<Naming>,
    on_intent: Option<OnViewIntent>,
}

impl SavedViews {
    pub fn new(views: Vec<TaskView>, me: Option<String>) -> Self {
        Self {
            views,
            me,
            selection: "all".into(),
            current: None,
            naming: None,
            on_intent: None,
        }
    }

    pub fn on_intent(&mut self, f: impl Fn(ViewIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }

    pub fn set_views(&mut self, views: Vec<TaskView>, cx: &mut Context<Self>) {
        self.views = views;
        cx.notify();
    }

    /// The sidebar's selection (a place or `view:<id>`) and the page's Filter and Display now.
    pub fn set_place(
        &mut self,
        selection: String,
        current: TasksViewPrefs,
        cx: &mut Context<Self>,
    ) {
        self.selection = selection;
        self.current = Some(current);
        cx.notify();
    }

    /// "Save as view…" from elsewhere (the view's ⋯): the name field opens here.
    pub fn start_naming(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.name_field("views-name".into(), String::new(), None, window, cx);
    }

    fn open_view(&self) -> Option<&TaskView> {
        let id = view_id_of(Some(&self.selection))?;
        self.views
            .iter()
            .find(|v| v.id == id && v.deleted_at.is_none())
    }

    fn changed(&self) -> bool {
        match (self.open_view(), &self.current) {
            (Some(v), Some(c)) => !same_prefs(&view_prefs_of(v, RowPreset::Standard), c),
            _ => false,
        }
    }

    fn say(&self, intent: ViewIntent, window: &mut Window, cx: &mut App) {
        if let Some(f) = self.on_intent.clone() {
            window.defer(cx, move |w, cx| f(intent, w, cx));
        }
    }

    fn name_field(
        &mut self,
        id: String,
        value: String,
        rename: Option<String>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let field = cx.new(|cx| {
            let mut f = TextField::single_line(SharedString::from(id), window, cx);
            f.set_value(value, window, cx);
            f
        });
        let target = rename.clone();
        let sub = cx.subscribe_in(
            &field,
            window,
            move |s, _, e: &TextFieldEvent, w, cx| match e {
                TextFieldEvent::Commit(v) => {
                    s.naming = None;
                    let name = v.trim().to_string();
                    if let Some(id) = target.clone() {
                        if !name.is_empty() {
                            s.say(ViewIntent::Rename { id, name }, w, cx);
                        }
                    } else if let Some(c) = s.current.clone() {
                        let place = s
                            .open_view()
                            .map_or_else(|| s.selection.clone(), view_place);
                        let (filters, display) = view_payload(&c);
                        let name = free_view_name(&name, &s.views);
                        s.say(
                            ViewIntent::Create {
                                name,
                                place,
                                filters,
                                display,
                            },
                            w,
                            cx,
                        );
                    }
                    cx.notify();
                }
                TextFieldEvent::Cancel => {
                    s.naming = None;
                    cx.notify();
                }
                TextFieldEvent::Change(_) => {}
            },
        );
        let handle = field.read(cx).focus_handle(cx);
        window.defer(cx, move |w, cx| handle.focus(w, cx));
        self.naming = Some(match rename {
            Some(id) => Naming::Rename(id, field, sub),
            None => Naming::New(field, sub),
        });
        cx.notify();
    }
}

impl Render for SavedViews {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let me = cx.entity().downgrade();
        let mut list = div().flex().flex_col().gap(sp(1.));
        for v in sidebar_views(&self.views, self.me.as_deref()) {
            let id = v.id.clone();
            if let Some(Naming::Rename(rid, field, _)) = &self.naming {
                if *rid == id {
                    list = list.child(field.clone());
                    continue;
                }
            }
            let mine = self.me.as_deref() == Some(v.owner_id.as_str());
            let (m1, m2, m3) = (me.clone(), me.clone(), me.clone());
            let (i1, i2, i3, name) = (id.clone(), id.clone(), id.clone(), v.name.clone());
            let mut row = div().flex().items_center().gap(sp(1.)).child(
                Button::new(SharedString::from(format!("view-{id}")), v.name.clone()).on_click(
                    move |w, cx| {
                        let selection = view_selection(&i1);
                        m1.update(cx, |s, cx| s.say(ViewIntent::Open { selection }, w, cx))
                            .ok();
                    },
                ),
            );
            if mine {
                for (up, word) in [(true, "up"), (false, "down")] {
                    let (m, id) = (me.clone(), id.clone());
                    let icon = if up {
                        IconName::ChevronUp
                    } else {
                        IconName::ChevronDown
                    };
                    row = row.child(
                        IconButton::new(
                            SharedString::from(format!("view-{id}-{word}")),
                            icon,
                            format!("Move {} {word}", v.name),
                        )
                        .on_click(move |w, cx| {
                            let id = id.clone();
                            m.update(cx, |s, cx| s.say(ViewIntent::Move { id, up }, w, cx))
                                .ok();
                        }),
                    );
                }
                row = row
                    .child(
                        IconButton::new(
                            SharedString::from(format!("view-{id}-rename")),
                            IconName::Pencil,
                            format!("Rename {}", v.name),
                        )
                        .on_click(move |w, cx| {
                            let (id, name) = (i2.clone(), name.clone());
                            m2.update(cx, |s, cx| {
                                s.name_field(
                                    format!("view-{id}-name"),
                                    name,
                                    Some(id.clone()),
                                    w,
                                    cx,
                                )
                            })
                            .ok();
                        }),
                    )
                    .child(
                        IconButton::new(
                            SharedString::from(format!("view-{id}-delete")),
                            IconName::Trash2,
                            format!("Delete {}", v.name),
                        )
                        .on_click(move |w, cx| {
                            let id = i3.clone();
                            m3.update(cx, |s, cx| s.say(ViewIntent::Delete { id }, w, cx))
                                .ok();
                        }),
                    );
            }
            list = list.child(row);
        }
        let mut root = div().flex().flex_col().gap(sp(2.)).child(list);
        if self.changed() {
            let (m1, m2) = (me.clone(), me.clone());
            root = root.child(
                div()
                    .flex()
                    .gap(sp(1.))
                    .child(Button::new("views-save-changes", "Save changes").on_click(
                        move |w, cx| {
                            m1.update(cx, |s, cx| {
                                if let (Some(v), Some(c)) = (s.open_view(), s.current.as_ref()) {
                                    let (filters, display) = view_payload(c);
                                    let intent = ViewIntent::Update {
                                        id: v.id.clone(),
                                        filters,
                                        display,
                                    };
                                    s.say(intent, w, cx);
                                }
                            })
                            .ok();
                        },
                    ))
                    .child(Button::new("views-reset", "Reset").on_click(move |w, cx| {
                        m2.update(cx, |s, cx| {
                            if let Some(v) = s.open_view() {
                                let prefs = view_prefs_of(v, RowPreset::Standard);
                                s.say(ViewIntent::Reset { prefs }, w, cx);
                            }
                        })
                        .ok();
                    })),
            );
        }
        root = match &self.naming {
            Some(Naming::New(field, _)) => root.child(field.clone()),
            _ => root.child(
                Button::new("views-save", "Save as view").on_click(move |w, cx| {
                    me.update(cx, |s, cx| {
                        s.name_field("views-name".into(), String::new(), None, w, cx)
                    })
                    .ok();
                }),
            ),
        };
        root
    }
}
