//! The Tasks rail (`bucket-rail.tsx`, NT-14): Inbox, Focus, Upcoming, My tasks and All, then the
//! projects without an area and each area with its projects (`sidebar.ts` `sidebarGroups`).
//! Editing projects lives in `rail_view.rs` (NT-34); saved views are NT-44. NV-8 drew it as React
//! does: places, the hairline, All, Views, loose projects, areas with counts and the drift marks.
//!
//! The traps this file exists for:
//!   - **The highlight reads the selection, the centre reads the place** (`tasks-ui.md`): the rail
//!     is handed the selection and a pick callback, never the place resolver.
//!   - **Rows take facts** (`ui-react.md`, "Long lists"): `RailModel` is worked out once per
//!     snapshot; drawing it builds plain `NavRow`s.

use std::rc::Rc;

use moduo_contracts::vocab::LabelColor;
use moduo_tasks_core::drops::RailDropTarget;
use moduo_tasks_core::is_drifted;
use moduo_tasks_core::place::{my_tasks_scope, open_count};
use moduo_tasks_core::sidebar::{bucket_dot_color, sidebar_groups};
use moduo_tasks_store::store::Snapshot;
use moduo_ui::gpui::{
    canvas, div, prelude::*, AnyElement, App, Bounds, Global, Pixels, Point, SharedString, Window,
};
use moduo_ui::icon::{Icon, IconName};
use moduo_ui::primitives::{AvatarHue, NavRow, NavRowDot, NavSectionHeader};
use moduo_ui::space::sp;
use moduo_ui::tokens::Token;
use moduo_ui::{findable, theme};

/// One project row.
#[derive(Clone, Debug, PartialEq)]
pub struct RailProject {
    pub id: String,
    pub name: String,
    pub color: LabelColor,
    pub open: usize,
    /// Open tasks whose scheduled time has passed (`isDrifted`).
    pub drift: usize,
}

/// One area and its projects.
#[derive(Clone, Debug, PartialEq)]
pub struct RailArea {
    pub id: String,
    pub name: String,
    /// Its projects' open tasks, for the header's count.
    pub open: usize,
    pub projects: Vec<RailProject>,
}

/// What the rail shows, from one snapshot.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct RailModel {
    pub inbox_open: usize,
    pub inbox_drift: usize,
    /// My open lined-up tasks (Focus).
    pub focus_open: usize,
    pub mine_open: usize,
    /// The open tasks outside the Inbox (All).
    pub all_open: usize,
    pub loose: Vec<RailProject>,
    pub areas: Vec<RailArea>,
}

/// The rail's places above the hairline, in order: (place, label). All sits under it.
pub const RAIL_PLACES: [(&str, &str); 4] = [
    ("inbox", "Inbox"),
    ("today", "Focus"),
    ("upcoming", "Upcoming"),
    ("mine", "My tasks"),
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
        let now = crate::words::clock().now.timestamp();
        let drift_in = |id: &str| {
            s.tasks
                .iter()
                .filter(|t| t.bucket_id == id && t.deleted_at.is_none() && is_drifted(t, now))
                .count()
        };
        let project = |b: &moduo_contracts::model::Bucket| RailProject {
            id: b.id.clone(),
            name: b.name.clone(),
            color: bucket_dot_color(b.color.as_deref()),
            open: open_in(&b.id),
            drift: drift_in(&b.id),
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
        let inbox_id = inbox.map(|b| b.id.as_str());
        let all_open = live
            .iter()
            .filter(|b| Some(b.id.as_str()) != inbox_id)
            .map(|b| open_in(&b.id))
            .sum();
        let open_ids: std::collections::HashSet<&str> = s
            .tasks
            .iter()
            .filter(|t| t.deleted_at.is_none() && t.category().is_open())
            .map(|t| t.id.as_str())
            .collect();
        let focus_open = s
            .queue
            .iter()
            .filter(|q| user.is_none_or(|u| q.user_id == u))
            .filter(|q| open_ids.contains(q.task_id.as_str()))
            .count();
        Self {
            inbox_open: inbox.map_or(0, |b| open_in(&b.id)),
            inbox_drift: inbox.map_or(0, |b| drift_in(&b.id)),
            focus_open,
            mine_open: open_count(&my_tasks_scope(&s.tasks, user)),
            all_open,
            loose: groups.loose.iter().map(project).collect(),
            areas: groups
                .areas
                .iter()
                .map(|a| {
                    let projects: Vec<RailProject> = a.projects.iter().map(project).collect();
                    RailArea {
                        id: a.area.id.clone(),
                        name: a.area.name.clone(),
                        open: projects.iter().map(|p| p.open).sum(),
                        projects,
                    }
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
        "today" => IconName::ListChecks,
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

/// The drift mark (`DriftMark`): a 6 px muted dot in a 16 px box.
pub(crate) fn drift_mark(id: SharedString, cx: &App) -> AnyElement {
    findable(div().id(id))
        .flex_none()
        .size(sp(4.))
        .flex()
        .items_center()
        .justify_center()
        .child(
            div()
                .size(sp(1.5))
                .rounded_full()
                .bg(theme::color(cx, Token::MutedForeground)),
        )
        .into_any_element()
}

fn project_row(p: &RailProject, selection: &str, on_pick: &OnPick, cx: &App) -> NavRow {
    let pick = on_pick.clone();
    let id = p.id.clone();
    let mut row = NavRow::new(SharedString::from(format!("rail-{}", p.id)), p.name.clone())
        .icon(NavRowDot::new(label_hue(p.color)))
        .current(selection == p.id)
        .on_select(move |w, cx| pick(&id, w, cx));
    if p.open > 0 {
        row = row.count(count(p.open));
    }
    if p.drift > 0 {
        row = row.indicator(drift_mark(format!("rail-{}-drift", p.id).into(), cx));
    }
    row
}

/// The rail, drawn from its model, with nothing to edit.
pub fn rail(model: &RailModel, selection: &str, on_pick: OnPick, cx: &App) -> AnyElement {
    let header = |a: &RailArea| {
        NavSectionHeader::new(
            SharedString::from(format!("rail-area-{}", a.id)),
            a.name.clone(),
        )
        .count(count(a.open))
        .into_any_element()
    };
    rail_with(
        model,
        selection,
        on_pick,
        RailParts {
            decorate: &|_, row| row,
            row: &|_, row| row,
            area_header: &header,
            collapsed: &|_| false,
            hairline: None,
            views: None,
            tail: Vec::new(),
        },
        cx,
    )
}

/// What wraps a project row (its menu, its rename field).
pub(crate) type Decorate<'a> = &'a dyn Fn(&RailProject, AnyElement) -> AnyElement;

/// What the editing rail adds to the rows.
pub(crate) struct RailParts<'a> {
    pub decorate: Decorate<'a>,
    /// What the editing rail adds to a project row itself (its ⋯ and + slot actions).
    pub row: &'a dyn Fn(&RailProject, NavRow) -> NavRow,
    /// An area's header (its count, fold, menu, rename field).
    pub area_header: &'a dyn Fn(&RailArea) -> AnyElement,
    /// Whether an area is folded away.
    pub collapsed: &'a dyn Fn(&str) -> bool,
    /// The hairline with its ⋯; a bare line when None.
    pub hairline: Option<AnyElement>,
    /// The Views group.
    pub views: Option<AnyElement>,
    /// After the areas: the name fields and "+ New project".
    pub tail: Vec<AnyElement>,
}

/// A group under a 8 px margin (`mt-2 flex flex-col gap-px`).
fn group() -> moduo_ui::gpui::Div {
    div().mt(sp(2.)).flex().flex_col().gap(sp(0.25))
}

/// The bare hairline (`SidebarHairline`): a 1 px line 4 px clear above and below.
pub(crate) fn hairline_line(cx: &App) -> moduo_ui::gpui::Div {
    div()
        .relative()
        .my(sp(1.))
        .h(sp(3.))
        .flex_none()
        .flex()
        .items_center()
        .px(sp(2.))
        .child(
            div()
                .h(sp(0.25))
                .flex_1()
                .bg(theme::color(cx, Token::Hairline)),
        )
}

/// The rail's scrolling rows.
pub(crate) fn rail_with(
    model: &RailModel,
    selection: &str,
    on_pick: OnPick,
    parts: RailParts<'_>,
    cx: &App,
) -> AnyElement {
    let mut col = div().flex().flex_col().gap(sp(0.25));
    let place_row = |place: &'static str, label: &'static str, n: usize| {
        let pick = on_pick.clone();
        let mut row = NavRow::new(SharedString::from(format!("rail-{place}")), label)
            .icon(Icon::new(icon_of(place)))
            .current(selection == place)
            .on_select(move |w, cx| pick(place, w, cx));
        if n > 0 {
            row = row.count(count(n));
        }
        row
    };
    for (place, label) in RAIL_PLACES {
        let n = match place {
            "inbox" => model.inbox_open,
            "today" => model.focus_open,
            "mine" => model.mine_open,
            _ => 0,
        };
        let mut row = place_row(place, label, n);
        if place == "inbox" && model.inbox_drift > 0 {
            row = row.indicator(drift_mark("rail-inbox-drift".into(), cx));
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
    col = col.child(parts.hairline.unwrap_or_else(|| {
        findable(div().id("rail-hairline"))
            .child(hairline_line(cx))
            .into_any_element()
    }));
    col = col.child(place_row("all", "All", model.all_open));
    col = col.children(parts.views);
    let project = |p: &RailProject| {
        let t = Some(RailDropTarget::Bucket(p.id.clone()));
        let row = zone(
            (parts.row)(p, project_row(p, selection, &on_pick, cx)),
            format!("rail-{}", p.id).into(),
            t,
        );
        (parts.decorate)(p, row)
    };
    if !model.loose.is_empty() {
        col = col.child(group().children(model.loose.iter().map(project)));
    }
    for a in &model.areas {
        let mut g = group().child((parts.area_header)(a));
        if !(parts.collapsed)(&a.id) {
            g = g.children(a.projects.iter().map(project));
        }
        col = col.child(g);
    }
    // The rows keep their height and scroll; a flex column would squeeze them to fit.
    // Findable: the parity player scrolls it to "+ New project".
    findable(div().id("tasks-rail"))
        .size_full()
        .overflow_y_scroll()
        .child(col.children(parts.tail))
        .into_any_element()
}
