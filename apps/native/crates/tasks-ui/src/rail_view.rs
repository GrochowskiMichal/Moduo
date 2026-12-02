//! The rail as an entity (NT-34; `bucket-rail.tsx` :246-673): the rail's rows plus project editing:
//! New project, Rename in place, Colour, Archive…, Delete…, reorder by drag, and the archived
//! projects with Unarchive (`archived-projects-view.tsx`).
//!
//! The traps this file exists for:
//!   - **It reports, the owner writes**: every change is a `RailIntent`; the rail draws the
//!     snapshot it is handed back, so a refused write never stays on screen.
//!   - **The Inbox can't be renamed, archived or deleted**: its menu doesn't offer them.
//!   - **A drop on a project in another area lands before it, in that area** (`project_order_drop`).

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;
use std::sync::Arc;

use moduo_tasks_core::sidebar::{bucket_color_options, project_order_drop, stored_bucket_color};
use moduo_tasks_store::store::Snapshot;
use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{
    canvas, div, prelude::*, AnyElement, App, Bounds, Context, Entity, MouseButton, Pixels, Point,
    SharedString, Subscription, Window,
};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::primitives::{
    Button, ContextMenu, DropdownMenu, FieldVariant, IconButton, IconButtonSize, MenuItem,
    MenuModel, NavSectionHeader, SidebarFooter, SidebarFooterItem, TextField, TextFieldEvent,
};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

use crate::rail::{hairline_line, rail_with, OnPick, RailArea, RailModel, RailParts, RailProject};
use crate::saved_views::{rail_rows, SavedViews};

/// What the person asked the rail for (the owner runs the commands).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RailIntent {
    CreateProject {
        name: String,
    },
    RenameProject {
        id: String,
        name: String,
    },
    /// A label hue name, None for neutral.
    ColorProject {
        id: String,
        color: Option<String>,
    },
    /// The reader's new order of every project, and the area the dragged one lands in.
    ReorderProject {
        id: String,
        order: Vec<String>,
        area_id: Option<String>,
        area_changed: bool,
    },
    ArchiveProject {
        id: String,
    },
    DeleteProject {
        id: String,
    },
    UnarchiveProject {
        id: String,
    },
    CreateArea {
        name: String,
    },
    RenameArea {
        id: String,
        name: String,
    },
    /// "Duplicate project…": the app opens its dialog.
    DuplicateProject {
        id: String,
    },
    /// "New project from template…": the app opens its dialog.
    NewProjectFromTemplate,
    DeleteArea {
        id: String,
    },
    /// "Import tasks…" (the hairline's ⋯): the app opens its dialog.
    Import,
    /// "New view": the rail opens the name field under the views; the app may follow it.
    NewView,
    /// A project row's +: a new task in that project (the app opens the list's new-task row).
    NewTaskIn {
        id: String,
    },
}

pub type OnRailIntent = Rc<dyn Fn(RailIntent, &mut Window, &mut App)>;

type Field = (Entity<TextField>, Vec<Subscription>);

/// What a rail menu item does to the rail.
type MenuAct = Rc<dyn Fn(&mut RailView, &mut Window, &mut Context<RailView>)>;

pub struct RailView {
    snapshot: Arc<Snapshot>,
    model: RailModel,
    selection: String,
    /// The reader's own project order (MOD-38).
    order: Vec<String>,
    can_edit: bool,
    on_intent: Option<OnRailIntent>,
    on_pick: Option<OnPick>,
    creating: Option<Field>,
    renaming: Option<(String, Field)>,
    archived_open: bool,
    press: Option<(String, Point<Pixels>)>,
    rects: Rc<RefCell<HashMap<String, Bounds<Pixels>>>>,
    /// The areas folded away.
    collapsed: HashSet<String>,
    saved: Option<Entity<SavedViews>>,
    _saved_sub: Option<Subscription>,
}

impl RailView {
    pub fn new(snapshot: Arc<Snapshot>, selection: &str) -> Self {
        Self {
            model: RailModel::of_ordered(&snapshot, &[]),
            snapshot,
            selection: selection.into(),
            order: Vec::new(),
            can_edit: true,
            on_intent: None,
            on_pick: None,
            creating: None,
            renaming: None,
            archived_open: false,
            press: None,
            rects: Rc::default(),
            collapsed: HashSet::new(),
            saved: None,
            _saved_sub: None,
        }
    }

    /// The saved views the rail lists under All (NT-44's entity, drawn as rail rows).
    pub fn set_saved_views(&mut self, saved: Option<Entity<SavedViews>>, cx: &mut Context<Self>) {
        if saved == self.saved {
            return;
        }
        self._saved_sub = saved
            .as_ref()
            .map(|s| cx.observe(s, |_, _, cx| cx.notify()));
        self.saved = saved;
        cx.notify();
    }

    pub fn saved_views(&self) -> Option<&Entity<SavedViews>> {
        self.saved.as_ref()
    }

    pub fn set_snapshot(&mut self, snapshot: Arc<Snapshot>, cx: &mut Context<Self>) {
        if !Arc::ptr_eq(&snapshot, &self.snapshot) {
            self.model = RailModel::of_ordered(&snapshot, &self.order);
            self.snapshot = snapshot;
            cx.notify();
        }
    }

    pub fn set_selection(&mut self, selection: &str, cx: &mut Context<Self>) {
        if self.selection != selection {
            self.selection = selection.into();
            cx.notify();
        }
    }

    /// This person's own project order (MOD-38): the rail draws in it.
    pub fn set_order(&mut self, order: Vec<String>, cx: &mut Context<Self>) {
        if order != self.order {
            self.order = order;
            self.model = RailModel::of_ordered(&self.snapshot, &self.order);
            cx.notify();
        }
    }

    pub fn set_can_edit(&mut self, can_edit: bool, cx: &mut Context<Self>) {
        self.can_edit = can_edit;
        cx.notify();
    }

    pub fn on_intent(&mut self, f: impl Fn(RailIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }

    pub fn on_pick(&mut self, f: impl Fn(&str, &mut Window, &mut App) + 'static) {
        self.on_pick = Some(Rc::new(f));
    }

    fn say(&self, intent: RailIntent, window: &mut Window, cx: &mut App) {
        if let Some(f) = self.on_intent.clone() {
            window.defer(cx, move |w, cx| f(intent, w, cx));
        }
    }

    fn field(
        &mut self,
        id: &str,
        value: &str,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Entity<TextField> {
        let id = SharedString::from(id.to_string());
        let value = value.to_string();
        cx.new(|cx| {
            let mut f = TextField::single_line(id, window, cx);
            f.set_value(value, window, cx);
            f
        })
    }

    fn start_create(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.start_new(false, window, cx);
    }

    /// A name field for a new project, or (` + "`area`" + `) a new area.
    fn start_new(&mut self, area: bool, window: &mut Window, cx: &mut Context<Self>) {
        let id = if area {
            "rail-new-area-field"
        } else {
            "rail-new-project-field"
        };
        // `NameInput` in `bucket-rail.tsx`: the row's own text, no box of its own; the row rings.
        let placeholder = if area {
            "Area name — Enter"
        } else {
            "Project name — Enter to add"
        };
        let field = cx.new(|cx| {
            TextField::single_line(SharedString::from(id), window, cx)
                .variant(FieldVariant::Bare)
                .focus_ring(false)
                // The row's label type (`FIELD_TEXT.row`: font-display text-base font-medium).
                .face(Family::Display, Token::FontWeightMedium)
                .placeholder(placeholder)
        });
        let sub = cx.subscribe_in(
            &field,
            window,
            move |r, _, e: &TextFieldEvent, w, cx| match e {
                TextFieldEvent::Commit(name) => {
                    let name = name.trim().to_string();
                    r.creating = None;
                    if !name.is_empty() {
                        let intent = if area {
                            RailIntent::CreateArea { name }
                        } else {
                            RailIntent::CreateProject { name }
                        };
                        r.say(intent, w, cx);
                    }
                    cx.notify();
                }
                TextFieldEvent::Cancel => {
                    r.creating = None;
                    cx.notify();
                }
                TextFieldEvent::Change(_) => {}
            },
        );
        field.read(cx).focus_handle(cx).focus(window, cx);
        self.creating = Some((field, vec![sub]));
        cx.notify();
    }

    fn start_rename(&mut self, id: String, window: &mut Window, cx: &mut Context<Self>) {
        let Some(name) = self
            .snapshot
            .buckets
            .iter()
            .find(|b| b.id == id)
            .map(|b| b.name.clone())
        else {
            return;
        };
        let field = self.field(&format!("rail-rename-{id}"), &name, window, cx);
        let pid = id.clone();
        let sub = cx.subscribe_in(
            &field,
            window,
            move |r, _, e: &TextFieldEvent, w, cx| match e {
                TextFieldEvent::Commit(value) => {
                    let value = value.trim().to_string();
                    r.renaming = None;
                    if !value.is_empty() && value != name {
                        r.say(
                            RailIntent::RenameProject {
                                id: pid.clone(),
                                name: value,
                            },
                            w,
                            cx,
                        );
                    }
                    cx.notify();
                }
                TextFieldEvent::Cancel => {
                    r.renaming = None;
                    cx.notify();
                }
                TextFieldEvent::Change(_) => {}
            },
        );
        let handle = field.read(cx).focus_handle(cx);
        window.defer(cx, move |w, cx| handle.focus(w, cx));
        self.renaming = Some((id, (field, vec![sub])));
        cx.notify();
    }

    fn menu(&self, id: &str, is_inbox: bool, cx: &mut Context<Self>) -> MenuModel {
        let me = cx.entity().downgrade();
        let act = |item: &str, label: &str, f: MenuAct| {
            let me = me.clone();
            MenuItem::action(format!("rail-{id}-{item}"), label.to_string()).on_select(
                move |w, cx| {
                    let f = f.clone();
                    me.update(cx, |r, cx| f(r, w, cx)).ok();
                },
            )
        };
        let mut items = vec![act(
            "new-project",
            "New project",
            Rc::new(|r, w, cx| r.start_create(w, cx)),
        )];
        if self.can_edit {
            items.push(act(
                "new-from-template",
                "New project from template…",
                Rc::new(|r, w, cx| r.say(RailIntent::NewProjectFromTemplate, w, cx)),
            ));
        }
        if is_inbox || !self.can_edit {
            return MenuModel::new(items);
        }
        let pid = id.to_string();
        let p = pid.clone();
        items.push(act(
            "rename",
            "Rename",
            Rc::new(move |r, w, cx| r.start_rename(p.clone(), w, cx)),
        ));
        let p = pid.clone();
        items.push(act(
            "duplicate",
            "Duplicate…",
            Rc::new(move |r, w, cx| r.say(RailIntent::DuplicateProject { id: p.clone() }, w, cx)),
        ));
        items.push(MenuItem::separator());
        items.push(MenuItem::label("Colour"));
        for opt in bucket_color_options() {
            let color = stored_bucket_color(opt.value).map(str::to_string);
            let p = pid.clone();
            items.push(act(
                &format!("color-{}", opt.value.as_str()),
                &opt.label,
                Rc::new(move |r, w, cx| {
                    r.say(
                        RailIntent::ColorProject {
                            id: p.clone(),
                            color: color.clone(),
                        },
                        w,
                        cx,
                    )
                }),
            ));
        }
        items.push(MenuItem::separator());
        let p = pid.clone();
        items.push(act(
            "archive",
            "Archive…",
            Rc::new(move |r, w, cx| r.say(RailIntent::ArchiveProject { id: p.clone() }, w, cx)),
        ));
        let p = pid;
        items.push(act(
            "delete",
            "Delete project…",
            Rc::new(move |r, w, cx| r.say(RailIntent::DeleteProject { id: p.clone() }, w, cx)),
        ));
        MenuModel::new(items)
    }

    fn area_menu(&self, id: &str, cx: &mut Context<Self>) -> MenuModel {
        if !self.can_edit {
            return MenuModel::new(Vec::new());
        }
        let me = cx.entity().downgrade();
        let (a, b) = (id.to_string(), id.to_string());
        let m2 = me.clone();
        MenuModel::new(vec![
            MenuItem::action(format!("rail-area-{id}-rename"), "Rename").on_select(move |w, cx| {
                let key = format!("area:{a}");
                me.update(cx, |r, cx| r.start_rename(key, w, cx)).ok();
            }),
            MenuItem::action(format!("rail-area-{id}-delete"), "Delete area").on_select(
                move |w, cx| {
                    let id = b.clone();
                    m2.update(cx, |r, cx| r.say(RailIntent::DeleteArea { id }, w, cx))
                        .ok();
                },
            ),
        ])
    }

    fn row_at(&self, p: Point<Pixels>) -> Option<String> {
        self.rects
            .borrow()
            .iter()
            .find(|(_, b)| b.contains(&p))
            .map(|(id, _)| id.clone())
    }

    fn drop_at(&mut self, p: Point<Pixels>, window: &mut Window, cx: &mut Context<Self>) {
        let Some((active, from)) = self.press.take() else {
            return;
        };
        let d = p - from;
        if f32::from(d.x).hypot(f32::from(d.y)) < 4.0 {
            return;
        }
        let Some(over) = self.row_at(p) else { return };
        let projects: Vec<_> = self
            .snapshot
            .buckets
            .iter()
            .filter(|b| !b.is_system)
            .cloned()
            .collect();
        let drop = project_order_drop(
            &projects,
            &self.snapshot.areas,
            &self.order,
            &active,
            &over,
            self.can_edit,
        );
        if let Some(drop) = drop {
            self.say(
                RailIntent::ReorderProject {
                    id: active,
                    order: drop.order,
                    area_id: drop.area_id,
                    area_changed: drop.area_changed,
                },
                window,
                cx,
            );
        }
    }

    /// The archived projects with Unarchive, opened from the footer's Archived.
    fn archived(&self, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let muted = theme::color(cx, Token::MutedForeground);
        let fg = theme::color(cx, Token::Foreground);
        let me = cx.entity().downgrade();
        let mut out = Vec::new();
        if !self.archived_open {
            return out;
        }
        let list = &self.snapshot.archived_buckets;
        if list.is_empty() {
            out.push(
                div()
                    .px(sp(2.))
                    .text_color(muted)
                    .child("No archived projects")
                    .into_any_element(),
            );
        }
        for b in list.iter() {
            let (id, me) = (b.id.clone(), me.clone());
            out.push(
                findable(
                    div()
                        .id(SharedString::from(format!("archived-{}", b.id)))
                        .aria_label(SharedString::from(b.name.clone())),
                )
                .flex()
                .items_center()
                .gap(sp(2.))
                .px(sp(2.))
                .child(div().flex_1().text_color(fg).child(b.name.clone()))
                .child(
                    Button::new(
                        SharedString::from(format!("archived-{}-restore", b.id)),
                        "Unarchive",
                    )
                    .on_click(move |w, cx| {
                        let id = id.clone();
                        me.update(cx, |r, cx| {
                            r.say(RailIntent::UnarchiveProject { id }, w, cx)
                        })
                        .ok();
                    }),
                )
                .into_any_element(),
            );
        }
        out
    }
}

impl RailView {
    /// The hairline and its ⋯ (`SidebarHairline`, `bucket-rail.tsx` :749): above it is yours,
    /// below it is shared. New project, New area, New view, Import, Won't do and Templates.
    fn hairline(&self, cx: &mut Context<Self>) -> AnyElement {
        let me = cx.entity().downgrade();
        let pick = self.on_pick.clone();
        let can_edit = self.can_edit;
        let act = move |id: &str, label: &str, f: MenuAct| {
            let me = me.clone();
            MenuItem::action(id.to_string(), label.to_string()).on_select(move |w, cx| {
                let f = f.clone();
                me.update(cx, |r, cx| f(r, w, cx)).ok();
            })
        };
        let go = move |id: &str, label: &str, place: &'static str| {
            let pick = pick.clone();
            MenuItem::action(id.to_string(), label.to_string()).on_select(move |w, cx| {
                if let Some(p) = &pick {
                    p(place, w, cx);
                }
            })
        };
        let build = move || {
            let mut items = Vec::new();
            if can_edit {
                items.push(
                    act(
                        "rail-menu-new-project",
                        "New project",
                        Rc::new(|r, w, cx| r.start_create(w, cx)),
                    )
                    .after_close(),
                );
                items.push(
                    act(
                        "rail-menu-new-from-template",
                        "New project from template…",
                        Rc::new(|r, w, cx| r.say(RailIntent::NewProjectFromTemplate, w, cx)),
                    )
                    .after_close(),
                );
                items.push(
                    act(
                        "rail-menu-new-area",
                        "New area…",
                        Rc::new(|r, w, cx| r.start_new(true, w, cx)),
                    )
                    .after_close(),
                );
            }
            items.push(
                act(
                    "rail-new-view",
                    "New view",
                    Rc::new(|r, w, cx| r.new_view(w, cx)),
                )
                .after_close(),
            );
            if can_edit {
                items.push(
                    act(
                        "rail-import",
                        "Import tasks…",
                        Rc::new(|r, w, cx| r.say(RailIntent::Import, w, cx)),
                    )
                    .after_close(),
                );
            }
            items.push(MenuItem::separator());
            items.push(go("rail-wontdo", "Won’t do", "wontdo"));
            items.push(go("rail-templates", "Templates", "templates"));
            MenuModel::new(items)
        };
        let trigger = IconButton::new("rail-hairline-more", IconName::Ellipsis, "Sidebar options")
            .size(IconButtonSize::Sm);
        findable(div().id("rail-hairline"))
            .group("rail-hair")
            .child(
                hairline_line(cx).child(
                    div()
                        .absolute()
                        .right(sp(1.5))
                        .opacity(0.)
                        .group_hover("rail-hair", |s| s.opacity(1.))
                        .child(DropdownMenu::new(
                            "rail-hairline-more",
                            trigger,
                            move |_, _| build(),
                        )),
                ),
            )
            .into_any_element()
    }

    /// "New view": the name field under the views.
    fn new_view(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(saved) = self.saved.clone() {
            saved.update(cx, |v, cx| v.start_naming(window, cx));
        }
        self.say(RailIntent::NewView, window, cx);
    }

    /// The Views group (TV-U8): no header until there's a view; its + opens a new one.
    fn views(&self, cx: &mut Context<Self>) -> Option<AnyElement> {
        let saved = self.saved.clone()?;
        let (has_views, extras) = {
            let s = saved.read(cx);
            (s.has_views(), s.has_extras())
        };
        if !has_views && !extras {
            return None;
        }
        let folded = self.collapsed.contains(VIEWS_GROUP);
        let (me, add) = (cx.entity().downgrade(), cx.entity().downgrade());
        let header = NavSectionHeader::new("views", "Views")
            .collapsed(folded)
            .on_toggle(move |_, cx| {
                me.update(cx, |r, cx| r.toggle(VIEWS_GROUP, cx)).ok();
            })
            .on_add("New view", move |w, cx| {
                add.update(cx, |r, cx| r.new_view(w, cx)).ok();
            });
        let mut g = div()
            .mt(sp(2.))
            .flex()
            .flex_col()
            .gap(sp(0.25))
            .child(header);
        if !folded {
            g = g.children(rail_rows(&saved, cx));
        }
        // The saved views' entity (its name field, its dialogs) sits outside the rows' gap.
        Some(div().child(g).child(saved).into_any_element())
    }

    fn toggle(&mut self, key: &str, cx: &mut Context<Self>) {
        if !self.collapsed.remove(key) {
            self.collapsed.insert(key.to_string());
        }
        cx.notify();
    }

    /// "+ New project" at the rows' end (`NewProjectRow`): a quiet row, not a button.
    fn new_project_row(&self, cx: &mut Context<Self>) -> AnyElement {
        let hover = theme::color(cx, Token::StateHover);
        let fg = theme::color(cx, Token::Foreground);
        text::font(
            findable(div().id("rail-new-project").aria_label("New project")),
            Family::Display,
            Token::TextBase,
            Token::FontWeightRegular,
            cx,
        )
        .mt(sp(1.))
        .flex_none()
        .flex()
        .items_center()
        .gap(sp(2.5))
        .min_w_0()
        .h(theme::px(cx, Token::RowH))
        .pl(sp(2.))
        .pr(sp(1.5))
        .rounded(theme::px(cx, Token::RadiusMd))
        .text_color(theme::color(cx, Token::MutedForeground))
        .cursor_pointer()
        .hover(move |s| s.bg(hover).text_color(fg))
        .on_click(cx.listener(|r, _, w, cx| r.start_create(w, cx)))
        .child(
            div()
                .flex_none()
                .w(theme::px(cx, Token::Icon))
                .flex()
                .items_center()
                .justify_center()
                .child(Icon::new(IconName::Plus).size(IconSize::Sm)),
        )
        .child("New project")
        .into_any_element()
    }

    /// The new-project name field in the "+ New project" row's place (`NavRowField`): the row's
    /// height, padding and icon slot, the label's type, and the row's ring while it is edited.
    fn name_field_row(&self, field: Entity<TextField>, cx: &mut Context<Self>) -> AnyElement {
        text::font(
            div().id("rail-new-project-row"),
            Family::Display,
            Token::TextBase,
            Token::FontWeightMedium,
            cx,
        )
        .mt(sp(1.))
        .flex_none()
        .flex()
        .items_center()
        .gap(sp(2.5))
        .min_w_0()
        .h(theme::px(cx, Token::RowH))
        // ring-2 ring-ring: a ring outside the row's box (`FIELD_RING`), as the web draws it; an
        // edge, not a shadow, which would fill the box under the text.
        .relative()
        .pl(sp(2.))
        .pr(sp(1.5))
        .child({
            let out = -moduo_ui::gpui::px(2.); // design-literal: ring-2 sits 2 px outside
            div()
                .absolute()
                .top(out)
                .left(out)
                .right(out)
                .bottom(out)
                .border_2()
                .border_color(theme::color(cx, Token::Ring))
                .rounded(theme::px(cx, Token::RadiusMd) - out)
        })
        .rounded(theme::px(cx, Token::RadiusMd))
        .text_color(theme::color(cx, Token::MutedForeground))
        .child(
            div()
                .flex_none()
                .w(theme::px(cx, Token::Icon))
                .flex()
                .items_center()
                .justify_center()
                .child(Icon::new(IconName::Plus).size(IconSize::Sm)),
        )
        .child(div().flex_1().min_w_0().child(field))
        .into_any_element()
    }

    /// Archived · Recently deleted, pinned under the rows (`SidebarFooter`, MOD-140).
    fn footer(&self, cx: &mut Context<Self>) -> AnyElement {
        let pick = self.on_pick.clone();
        let me = cx.entity().downgrade();
        SidebarFooter::new(vec![
            SidebarFooterItem::new("rail-archived", IconName::Archive, "Archived")
                .active(self.archived_open)
                .on_select(move |_, cx| {
                    me.update(cx, |r, cx| {
                        r.archived_open = !r.archived_open;
                        cx.notify();
                    })
                    .ok();
                }),
            SidebarFooterItem::new("rail-trash", IconName::Trash2, "Recently deleted")
                .active(self.selection == "trash")
                .on_select(move |w, cx| {
                    if let Some(p) = &pick {
                        p("trash", w, cx);
                    }
                }),
        ])
        .into_any_element()
    }
}

/// The Views group's fold key.
const VIEWS_GROUP: &str = "views";

impl Render for RailView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let me = cx.entity().downgrade();
        let pick: OnPick = match self.on_pick.clone() {
            Some(p) => p,
            None => Rc::new(|_, _, _| {}),
        };
        let renaming = self
            .renaming
            .as_ref()
            .map(|(id, (f, _))| (id.clone(), f.clone()));
        let rects = self.rects.clone();
        let menus: HashMap<String, MenuModel> = std::iter::once("inbox".to_string())
            .chain(
                self.snapshot
                    .buckets
                    .iter()
                    .filter(|b| !b.is_system)
                    .map(|b| b.id.clone()),
            )
            .map(|id| {
                let inbox = id == "inbox";
                let m = self.menu(&id, inbox, cx);
                (id, m)
            })
            .collect();
        let menus = Rc::new(RefCell::new(menus));
        let can_edit = self.can_edit;
        let slots =
            |p: &RailProject, row: moduo_ui::primitives::NavRow| -> moduo_ui::primitives::NavRow {
                if !can_edit {
                    return row;
                }
                let model = menus.borrow().get(&p.id).cloned();
                let (me, id) = (me.clone(), p.id.clone());
                let row = row.on_add(format!("New task in {}", p.name), move |w, cx| {
                    let id = id.clone();
                    me.update(cx, |r, cx| r.say(RailIntent::NewTaskIn { id }, w, cx))
                        .ok();
                });
                match model {
                    Some(m) => row.menu(move |_| m.clone()),
                    None => row,
                }
            };
        let decorate = |p: &RailProject, row: AnyElement| -> AnyElement {
            if let Some((_, field)) = renaming.as_ref().filter(|(id, _)| *id == p.id) {
                return div().px(sp(1.)).child(field.clone()).into_any_element();
            }
            let model = menus
                .borrow()
                .get(&p.id)
                .cloned()
                .unwrap_or_else(|| MenuModel::new(Vec::new()));
            let (id, me, rects) = (p.id.clone(), me.clone(), rects.clone());
            let key = id.clone();
            div()
                .relative()
                .on_mouse_down(MouseButton::Left, move |e, _, cx| {
                    let id = id.clone();
                    me.update(cx, |r, _| r.press = Some((id, e.position))).ok();
                })
                .child(ContextMenu::new(
                    format!("rail-{}-ctx", p.id),
                    row,
                    move |_, _| model.clone(),
                ))
                .child(
                    canvas(
                        move |b, _, _| {
                            rects.borrow_mut().insert(key.clone(), b);
                        },
                        |_, _, _, _| {},
                    )
                    .absolute()
                    .inset_0()
                    .size_full(),
                )
                .into_any_element()
        };
        let area_menus: HashMap<String, MenuModel> = self
            .snapshot
            .areas
            .iter()
            .map(|a| (a.id.clone(), self.area_menu(&a.id, cx)))
            .collect();
        let area_menus = Rc::new(RefCell::new(area_menus));
        let renaming_area = renaming
            .as_ref()
            .and_then(|(k, f)| k.strip_prefix("area:").map(|a| (a.to_string(), f.clone())));
        let collapsed = self.collapsed.clone();
        let can_edit = self.can_edit;
        let area_header = |a: &RailArea| -> AnyElement {
            if let Some((_, field)) = renaming_area.as_ref().filter(|(id, _)| *id == a.id) {
                return div().px(sp(1.)).child(field.clone()).into_any_element();
            }
            let model = area_menus
                .borrow_mut()
                .remove(&a.id)
                .unwrap_or_else(|| MenuModel::new(Vec::new()));
            let key = format!("area:{}", a.id);
            let me = me.clone();
            let mut header = NavSectionHeader::new(
                SharedString::from(format!("rail-area-{}", a.id)),
                a.name.clone(),
            )
            .count(u32::try_from(a.open).unwrap_or(u32::MAX))
            .collapsed(collapsed.contains(&key))
            .on_toggle(move |_, cx| {
                me.update(cx, |r, cx| r.toggle(&key, cx)).ok();
            });
            if can_edit {
                header = header.menu(move || model.clone());
            }
            header.into_any_element()
        };
        let is_collapsed = |id: &str| collapsed.contains(&format!("area:{id}"));
        let mut tail: Vec<AnyElement> = Vec::new();
        if let Some((field, _)) = &self.creating {
            tail.push(self.name_field_row(field.clone(), cx));
        } else if self.can_edit {
            tail.push(self.new_project_row(cx));
        }
        tail.extend(self.archived(cx));
        let inbox_menu = menus
            .borrow_mut()
            .remove("inbox")
            .unwrap_or_else(|| MenuModel::new(Vec::new()));
        let hairline = self.hairline(cx);
        let views = self.views(cx);
        let body = rail_with(
            &self.model,
            &self.selection,
            pick,
            RailParts {
                decorate: &decorate,
                row: &slots,
                area_header: &area_header,
                collapsed: &is_collapsed,
                hairline: Some(hairline),
                views,
                tail,
            },
            cx,
        );
        let footer = self.footer(cx);
        div()
            .size_full()
            .flex()
            .flex_col()
            .gap(sp(3.))
            .on_mouse_up(
                MouseButton::Left,
                cx.listener(|r, e: &moduo_ui::gpui::MouseUpEvent, w, cx| {
                    r.drop_at(e.position, w, cx)
                }),
            )
            .child(div().flex_1().min_h_0().child(
                ContextMenu::new("rail-inbox-ctx", body, move |_, _| inbox_menu.clone()).fill(),
            ))
            .child(footer)
    }
}
