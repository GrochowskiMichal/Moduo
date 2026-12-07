//! The rail (NT-34; `bucket-rail.tsx` :246-673; old `rail.rs`, `rail_view.rs`): the places, the
//! hairline with its ⋯, All, the saved views, the loose projects, each area with its projects, the
//! quiet "+ New project" row, and the footer (Archived · Recently deleted). It edits projects: New
//! project, Rename in place, Colour, Archive…, Delete…, reorder by drag, Unarchive.
//!
//! The traps this module exists for:
//!   - **The highlight reads the selection, the centre reads the place** (`tasks-ui.md`): the rail
//!     draws `ctx.selection`; a pick is `UiRequest::Pick`, never a place of its own.
//!   - **It reports, the owner writes**: every change is a `RailIntent`; the rail draws the
//!     snapshot it is handed back, so a refused write never stays on screen.
//!   - **The Inbox can't be renamed, archived or deleted**: its menu doesn't offer them.
//!   - **A drop on a project in another area lands before it, in that area** (`project_order_drop`).

pub mod menus;
pub mod model;

use std::collections::HashSet;

use moduo_tasks_core::drops::rail_drop_action;
use moduo_tasks_core::sidebar::project_order_drop;
use moduo_ui::rune::{self, El, TextEdit};

use crate::host::TasksHost;
use crate::intent::{RailIntent, TasksIntent};
use crate::ui::{Ctx, Out, Surface, TasksUi, UiRequest};

pub use menus::{area_menu, hairline_menu, project_menu};
pub use model::{
    count, drop_target_of, icon_of, label_hue, RailArea, RailModel, RailProject, RAIL_PLACES,
};

/// The Views group's fold key.
pub const VIEWS_GROUP: &str = "views";

/// The fold key of an area's group.
pub fn area_key(id: &str) -> String {
    format!("area:{id}")
}

/// The name field for a new project or area (`NameInput`).
#[derive(Clone, Debug)]
pub struct Creating {
    /// A new area, else a new project.
    pub area: bool,
    pub edit: TextEdit,
}

impl Creating {
    /// The field's element key.
    pub fn key(&self) -> &'static str {
        if self.area {
            "rail-new-area-field"
        } else {
            "rail-new-project-field"
        }
    }

    /// The field's placeholder.
    pub fn placeholder(&self) -> &'static str {
        if self.area {
            "Area name — Enter"
        } else {
            "Project name — Enter to add"
        }
    }
}

/// A project (or, `area:<id>`, an area) being renamed in place.
#[derive(Clone, Debug)]
pub struct Renaming {
    /// A project id, or `area:<id>`.
    pub id: String,
    /// The name it had (an unchanged name sends nothing).
    pub was: String,
    pub edit: TextEdit,
}

impl Renaming {
    /// The field's element key.
    pub fn key(&self) -> String {
        format!("rail-rename-{}", self.id)
    }

    /// The area being renamed, if it is one.
    pub fn area(&self) -> Option<&str> {
        self.id.strip_prefix("area:")
    }
}

/// The rail's state: its model from the snapshot and its own UI state.
#[derive(Default)]
pub struct RailState {
    /// What the rail shows, worked out on each sync.
    pub model: RailModel,
    /// The reader's own project order (MOD-38), from the synced prefs (`Reply::ProjectOrder`).
    pub order: Vec<String>,
    pub creating: Option<Creating>,
    pub renaming: Option<Renaming>,
    /// The footer's Archived list is open.
    pub archived_open: bool,
    /// The project row being dragged (pressed and moved past the drag threshold).
    pub dragging: Option<String>,
    /// The folded groups: `area:<id>` and `views`.
    pub collapsed: HashSet<String>,
}

impl RailState {
    fn rebuild(&mut self, ctx: &Ctx) {
        self.model = RailModel::of_ordered(&ctx.snapshot, &self.order, ctx.clock.now.timestamp());
    }

    /// This person's own project order (MOD-38): the rail draws in it.
    pub fn set_order(&mut self, order: Vec<String>, ctx: &Ctx) {
        if order != self.order {
            self.order = order;
            self.rebuild(ctx);
        }
    }

    /// Open a place (a row, the footer's Recently deleted, the ⋯'s Templates and Won't do).
    pub fn pick(&mut self, place: &str, out: &mut Out) {
        out.request(UiRequest::Pick(place.to_string()));
    }

    /// Whether a group (`area:<id>`, `views`) is folded away.
    pub fn is_collapsed(&self, key: &str) -> bool {
        self.collapsed.contains(key)
    }

    /// Fold or unfold a group (an area's header, the Views header).
    pub fn toggle(&mut self, key: &str) {
        if !self.collapsed.remove(key) {
            self.collapsed.insert(key.to_string());
        }
    }

    /// The footer's Archived: the archived projects with Unarchive, under the rows.
    pub fn toggle_archived(&mut self) {
        self.archived_open = !self.archived_open;
    }

    pub fn unarchive(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        if ctx.can_edit {
            out.push(TasksIntent::Rail(RailIntent::UnarchiveProject {
                id: id.into(),
            }));
        }
    }

    /// "+ New project" (the row, a menu): its name field, focused.
    pub fn start_new_project(&mut self, ctx: &Ctx, out: &mut Out) {
        self.start_new(false, ctx, out);
    }

    /// "New area…": its name field, focused.
    pub fn start_new_area(&mut self, ctx: &Ctx, out: &mut Out) {
        self.start_new(true, ctx, out);
    }

    fn start_new(&mut self, area: bool, ctx: &Ctx, out: &mut Out) {
        if !ctx.can_edit {
            return;
        }
        let c = Creating {
            area,
            edit: TextEdit::new(""),
        };
        out.focus(c.key());
        self.creating = Some(c);
    }

    /// Enter in the name field: a non-empty name creates the project or area.
    pub fn commit_new(&mut self, _ctx: &Ctx, out: &mut Out) {
        let Some(c) = self.creating.take() else {
            return;
        };
        let name = c.edit.text.trim().to_string();
        if name.is_empty() {
            return;
        }
        out.push(TasksIntent::Rail(if c.area {
            RailIntent::CreateArea { name }
        } else {
            RailIntent::CreateProject { name }
        }));
    }

    /// Esc in the name field.
    pub fn cancel_new(&mut self) {
        self.creating = None;
    }

    /// Rename in place: a project id, or `area:<id>`.
    pub fn start_rename(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        if !ctx.can_edit {
            return;
        }
        let name = match id.strip_prefix("area:") {
            Some(area) => ctx
                .snapshot
                .areas
                .iter()
                .find(|a| a.id == area)
                .map(|a| a.name.clone()),
            None => ctx
                .snapshot
                .buckets
                .iter()
                .find(|b| b.id == id && !b.is_system)
                .map(|b| b.name.clone()),
        };
        let Some(name) = name else { return };
        let r = Renaming {
            id: id.into(),
            edit: TextEdit::new(name.clone()),
            was: name,
        };
        out.focus(r.key());
        self.renaming = Some(r);
    }

    /// Enter in the rename field: a changed, non-empty name is sent.
    pub fn commit_rename(&mut self, _ctx: &Ctx, out: &mut Out) {
        let Some(r) = self.renaming.take() else {
            return;
        };
        let name = r.edit.text.trim().to_string();
        if name.is_empty() || name == r.was {
            return;
        }
        out.push(TasksIntent::Rail(match r.area() {
            Some(area) => RailIntent::RenameArea {
                id: area.into(),
                name,
            },
            None => RailIntent::RenameProject { id: r.id, name },
        }));
    }

    pub fn cancel_rename(&mut self) {
        self.renaming = None;
    }

    /// A project row's +: a new task in that project.
    pub fn new_task_in(&mut self, id: &str, ctx: &Ctx, out: &mut Out) {
        if ctx.can_edit {
            out.push(TasksIntent::Rail(RailIntent::NewTaskIn { id: id.into() }));
        }
    }

    /// A project row pressed and moved past the drag threshold.
    pub fn start_drag(&mut self, id: &str) {
        self.dragging = Some(id.into());
    }

    /// The drag let go over `over` (a project row): the reader's new order, and the area the
    /// dragged one lands in. Nothing when released where it started or off a project.
    pub fn drop_project(&mut self, over: Option<&str>, ctx: &Ctx, out: &mut Out) {
        let Some(active) = self.dragging.take() else {
            return;
        };
        let Some(over) = over else { return };
        let projects: Vec<_> = ctx
            .snapshot
            .buckets
            .iter()
            .filter(|b| !b.is_system)
            .cloned()
            .collect();
        let Some(drop) = project_order_drop(
            &projects,
            &ctx.snapshot.areas,
            &self.order,
            &active,
            over,
            ctx.can_edit,
        ) else {
            return;
        };
        // Drawn in the new order at once; the app keeps it in the synced prefs.
        self.order = drop.order.clone();
        self.rebuild(ctx);
        out.push(TasksIntent::Rail(RailIntent::ReorderProject {
            id: active,
            order: drop.order,
            area_id: drop.area_id,
            area_changed: drop.area_changed,
        }));
    }

    /// A task dragged from the List (or Board) let go on rail row `row` (a place or a project
    /// id): what the row does with it (NT-33). Answers whether the rail took the drop (the Inbox
    /// swallows it; Upcoming and All are no drop zone).
    pub fn drop_task(&mut self, row: &str, task_id: &str, ctx: &Ctx, out: &mut Out) -> bool {
        let Some(target) = drop_target_of(row) else {
            return false;
        };
        let Some(target) = target else {
            return true;
        };
        let Some(task) = ctx.task(task_id) else {
            return true;
        };
        let me = ctx.user();
        let queued: Vec<String> = ctx
            .snapshot
            .queue
            .iter()
            .filter(|q| Some(q.user_id.as_str()) == me)
            .map(|q| q.task_id.clone())
            .collect();
        let inbox = crate::ui::inputs_of(&ctx.snapshot).inbox_id;
        if let Some(action) = rail_drop_action(&target, task, &queued, me, inbox.as_deref()) {
            if ctx.can_edit {
                out.push(TasksIntent::RailDrop(action));
            }
        }
        true
    }
}

impl Surface for RailState {
    fn sync(&mut self, ctx: &Ctx, _out: &mut Out) {
        self.rebuild(ctx);
        if !ctx.can_edit {
            self.creating = None;
            self.renaming = None;
        }
        // A project renamed away under the field closes it.
        if let Some(r) = &self.renaming {
            let gone = match r.area() {
                Some(a) => !ctx.snapshot.areas.iter().any(|x| x.id == a),
                None => !ctx.snapshot.buckets.iter().any(|b| b.id == r.id),
            };
            if gone {
                self.renaming = None;
            }
        }
    }
}

/// The rail, whole: rows, views, tail and footer (old `rail_view.rs` `Render for RailView`).
pub fn rail_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `rail_view.rs` `render`, `rail.rs` `rail_with`).
    rune::text("rail")
}

/// The hairline and its ⋯ ([`hairline_menu`]).
pub fn hairline_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `rail_view.rs` `hairline`, `rail.rs` `hairline_line`).
    rune::text("hairline")
}

/// The Views group: its header (fold, +) and the view rows; none until there's a view.
pub fn views_group_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `rail_view.rs` `views`).
    rune::text("views")
}

/// One project row: dot, name, count, drift mark, ⋯ and + slots, its context menu, its drag.
pub fn project_row_view<S: TasksHost>(_t: &TasksUi, _p: &RailProject) -> El {
    // TODO(rune-port): draw (old `rail.rs` `project_row`, `rail_view.rs` `decorate`, `slots`).
    rune::text("project")
}

/// The drift mark (`DriftMark`): a 6 px muted dot in a 16 px box.
pub fn drift_mark_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `rail.rs` `drift_mark`).
    rune::text("·")
}

/// An area's header: count, fold, menu, or its rename field.
pub fn area_header_view<S: TasksHost>(_t: &TasksUi, _a: &RailArea) -> El {
    // TODO(rune-port): draw (old `rail_view.rs` `area_header`).
    rune::text("area")
}

/// "+ New project" at the rows' end, or the name field in its place.
pub fn new_project_row_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `rail_view.rs` `new_project_row`, `name_field_row`).
    rune::text("New project")
}

/// The archived projects with Unarchive, opened from the footer's Archived.
pub fn archived_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `rail_view.rs` `archived`).
    rune::text("archived")
}

/// Archived · Recently deleted, pinned under the rows (`SidebarFooter`).
pub fn footer_view<S: TasksHost>(_t: &TasksUi) -> El {
    // TODO(rune-port): draw (old `rail_view.rs` `footer`).
    rune::text("footer")
}
