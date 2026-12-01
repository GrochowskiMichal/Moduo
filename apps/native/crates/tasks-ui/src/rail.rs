//! The Tasks rail (`bucket-rail.tsx`, NT-14): Inbox, Focus, Upcoming, My tasks and All, then the
//! projects without an area and each area with its projects (`sidebar.ts` `sidebarGroups`).
//! Editing projects lives in `rail_view.rs` (NT-34); saved views are NT-44.
//!
//! The traps this file exists for:
//!   - **The highlight reads the selection, the centre reads the place** (`tasks-ui.md`): the rail
//!     is handed the selection and a pick callback, never the place resolver.
//!   - **Rows take facts** (`ui-react.md`, "Long lists"): `RailModel` is worked out once per
//!     snapshot; drawing it builds plain `NavRow`s.

use std::rc::Rc;

use moduo_contracts::vocab::LabelColor;
use moduo_tasks_core::drops::RailDropTarget;
use moduo_tasks_core::place::{my_tasks_scope, open_count};
use moduo_tasks_core::sidebar::{bucket_dot_color, sidebar_groups};
use moduo_tasks_store::store::Snapshot;
use moduo_ui::gpui::{
    canvas, div, prelude::*, AnyElement, App, Bounds, Global, Pixels, Point, SharedString, Window,
};
use moduo_ui::icon::{Icon, IconName};
use moduo_ui::primitives::{AvatarHue, NavRow, NavRowDot, NavSectionHeader};
use moduo_ui::space::sp;

/// One project row.
#[derive(Clone, Debug, PartialEq)]
pub struct RailProject {
    pub id: String,
    pub name: String,
    pub color: LabelColor,
    pub open: usize,
}

/// One area and its projects.
#[derive(Clone, Debug, PartialEq)]
pub struct RailArea {
    pub id: String,
    pub name: String,
    pub projects: Vec<RailProject>,
}

/// What the rail shows, from one snapshot.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct RailModel {
    pub inbox_open: usize,
    pub mine_open: usize,
    pub loose: Vec<RailProject>,
    pub areas: Vec<RailArea>,
}

/// The rail's fixed places, in order: (place, label, id).
pub const RAIL_PLACES: [(&str, &str); 5] = [
    ("inbox", "Inbox"),
    ("today", "Focus"),
    ("upcoming", "Upcoming"),
    ("mine", "My tasks"),
    ("all", "All"),
];

impl RailModel {
    pub fn of(s: &Snapshot) -> Self {
        Self::of_ordered(s, &[])
    }

    /// With this person's own project order (MOD-38).
    pub fn of_ordered(s: &Snapshot, order: &[String]) -> Self {
        let open_in = |id: &str| {
            s.tasks
                .iter()
                .filter(|t| t.bucket_id == id && t.deleted_at.is_none() && t.category().is_open())
                .count()
        };
        let project = |b: &moduo_contracts::model::Bucket| RailProject {
            id: b.id.clone(),
            name: b.name.clone(),
            color: bucket_dot_color(b.color.as_deref()),
            open: open_in(&b.id),
        };
        // A soft-deleted project has no row (`derived::live_buckets_of`).
        let live: Vec<_> = s
            .buckets
            .iter()
            .filter(|b| b.deleted_at.as_deref().is_none_or(str::is_empty))
            .cloned()
            .collect();
        let inbox = live
            .iter()
            .find(|b| b.is_system && b.owner_id == s.user_id)
            .or_else(|| live.iter().find(|b| b.is_system));
        let user = Some(s.user_id.as_str()).filter(|u| !u.is_empty());
        let groups = sidebar_groups(&live, &s.areas, order);
        Self {
            inbox_open: inbox.map_or(0, |b| open_in(&b.id)),
            mine_open: open_count(&my_tasks_scope(&s.tasks, user)),
            loose: groups.loose.iter().map(project).collect(),
            areas: groups
                .areas
                .iter()
                .map(|a| RailArea {
                    id: a.area.id.clone(),
                    name: a.area.name.clone(),
                    projects: a.projects.iter().map(project).collect(),
                })
                .collect(),
        }
    }
}

/// A stored label colour as the hue the primitives draw.
pub(crate) fn label_hue(color: LabelColor) -> AvatarHue {
    match color {
        LabelColor::Blue => AvatarHue::Blue,
        LabelColor::Green => AvatarHue::Green,
        LabelColor::Amber | LabelColor::Red => AvatarHue::Amber,
        LabelColor::Violet => AvatarHue::Violet,
        LabelColor::Teal => AvatarHue::Teal,
        LabelColor::Pink => AvatarHue::Pink,
        LabelColor::Gray => AvatarHue::Gray,
    }
}

fn icon_of(place: &str) -> IconName {
    match place {
        "inbox" => IconName::Inbox,
        "today" => IconName::Zap,
        "upcoming" => IconName::CalendarDays,
        "mine" => IconName::UserRound,
        _ => IconName::Layers,
    }
}

/// Where the rail's rows sit, recorded while they are painted (NT-33): the List's drag hits them
/// first. A row with no target (the Inbox) swallows a drop.
#[derive(Default)]
pub struct RailZones(std::cell::RefCell<Vec<Zone>>);

/// A rail row: its id, what it takes (None: swallows) and where it sits.
type Zone = (SharedString, Option<RailDropTarget>, Bounds<Pixels>);

impl Global for RailZones {}

impl RailZones {
    fn record(cx: &mut App, row: SharedString, target: Option<RailDropTarget>, b: Bounds<Pixels>) {
        if !cx.has_global::<RailZones>() {
            cx.set_global(RailZones::default());
        }
        let mut zones = cx.global::<RailZones>().0.borrow_mut();
        zones.retain(|(r, ..)| *r != row);
        zones.push((row, target, b));
    }

    /// The rail row under the pointer: Some(target) (None for the Inbox), or None off the rail.
    pub fn hit(cx: &App, p: Point<Pixels>) -> Option<Option<RailDropTarget>> {
        let zones = cx.try_global::<RailZones>()?.0.borrow();
        zones
            .iter()
            .find(|(_, _, b)| b.contains(&p))
            .map(|(_, t, _)| t.clone())
    }
}

/// A rail row that takes drops.
fn zone(row: NavRow, id: SharedString, target: Option<RailDropTarget>) -> AnyElement {
    div()
        .relative()
        .child(row)
        .child(
            canvas(
                move |b, _, cx| RailZones::record(cx, id.clone(), target.clone(), b),
                |_, _, _, _| {},
            )
            .absolute()
            .inset_0()
            .size_full(),
        )
        .into_any_element()
}

/// Opens a place (the frame's `PlanState::pick`).
pub type OnPick = Rc<dyn Fn(&str, &mut Window, &mut App)>;

fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

fn project_row(p: &RailProject, selection: &str, level: u8, on_pick: &OnPick) -> NavRow {
    let pick = on_pick.clone();
    let id = p.id.clone();
    let mut row = NavRow::new(SharedString::from(format!("rail-{}", p.id)), p.name.clone())
        .icon(NavRowDot::new(label_hue(p.color)))
        .current(selection == p.id)
        .level(level)
        .on_select(move |w, cx| pick(&id, w, cx));
    if p.open > 0 {
        row = row.count(count(p.open));
    }
    row
}

/// The rail, drawn from its model.
pub fn rail(model: &RailModel, selection: &str, on_pick: OnPick) -> AnyElement {
    rail_with(
        model,
        selection,
        on_pick,
        &|_, row| row,
        &|_, row| row,
        None,
        Vec::new(),
    )
}

/// What wraps a project row (its menu, its rename field).
pub(crate) type Decorate<'a> = &'a dyn Fn(&RailProject, AnyElement) -> AnyElement;
/// What wraps an area's header (its menu, its rename field).
pub(crate) type DecorateArea<'a> = &'a dyn Fn(&RailArea, AnyElement) -> AnyElement;

/// The rail with each project row decorated, an action beside "Projects" and rows after them.
pub(crate) fn rail_with(
    model: &RailModel,
    selection: &str,
    on_pick: OnPick,
    decorate: Decorate<'_>,
    decorate_area: DecorateArea<'_>,
    projects_action: Option<AnyElement>,
    footer: Vec<AnyElement>,
) -> AnyElement {
    let mut col = div()
        .id("tasks-rail")
        .size_full()
        .flex()
        .flex_col()
        .gap(sp(0.5))
        .overflow_y_scroll();
    for (place, label) in RAIL_PLACES {
        let pick = on_pick.clone();
        let mut row = NavRow::new(SharedString::from(format!("rail-{place}")), label)
            .icon(Icon::new(icon_of(place)))
            .current(selection == place)
            .on_select(move |w, cx| pick(place, w, cx));
        let n = match place {
            "inbox" => model.inbox_open,
            "mine" => model.mine_open,
            _ => 0,
        };
        if n > 0 {
            row = row.count(count(n));
        }
        let target = match place {
            "inbox" => Some(None),
            "today" => Some(Some(RailDropTarget::Queue)),
            "mine" => Some(Some(RailDropTarget::Mine)),
            _ => None,
        };
        col = match target {
            Some(t) => col.child(zone(row, format!("rail-{place}").into(), t)),
            None => col.child(row),
        };
    }
    let has_projects = !model.loose.is_empty() || !model.areas.is_empty();
    if has_projects || projects_action.is_some() {
        col = col.child(div().h(sp(3.)));
        col = col.child(
            div()
                .flex()
                .items_center()
                .child(
                    div()
                        .flex_1()
                        .child(NavSectionHeader::new("rail-projects", "Projects")),
                )
                .children(projects_action),
        );
    }
    for p in &model.loose {
        let t = Some(RailDropTarget::Bucket(p.id.clone()));
        let row = zone(
            project_row(p, selection, 0, &on_pick),
            format!("rail-{}", p.id).into(),
            t,
        );
        col = col.child(decorate(p, row));
    }
    for a in &model.areas {
        let header = NavSectionHeader::new(
            SharedString::from(format!("rail-area-{}", a.id)),
            a.name.clone(),
        )
        .into_any_element();
        col = col.child(decorate_area(a, header));
        for p in &a.projects {
            let t = Some(RailDropTarget::Bucket(p.id.clone()));
            let row = zone(
                project_row(p, selection, 1, &on_pick),
                format!("rail-{}", p.id).into(),
                t,
            );
            col = col.child(decorate(p, row));
        }
    }
    col.children(footer).into_any_element()
}
