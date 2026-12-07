//! What the rail shows, from one snapshot (`bucket-rail.tsx`, NT-14; old `rail.rs`): Inbox,
//! Focus, Upcoming, My tasks and All, then the projects without an area and each area with its
//! projects (`sidebar.ts` `sidebarGroups`), with open counts and drift marks.
//!
//! The trap: **rows take facts** (`ui-react.md`, "Long lists"): [`RailModel`] is worked out once
//! per snapshot (in `RailState::sync`); drawing it only lays out rows.

use std::collections::HashSet;

use jiff::Timestamp;
use moduo_contracts::model::Bucket;
use moduo_contracts::vocab::LabelColor;
use moduo_tasks_core::drops::RailDropTarget;
use moduo_tasks_core::is_drifted;
use moduo_tasks_core::place::{my_tasks_scope, open_count};
use moduo_tasks_core::sidebar::{bucket_dot_color, sidebar_groups};
use moduo_tasks_store::store::Snapshot;
use moduo_ui::primitives::AvatarHue;
use moduo_ui::IconName;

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
    /// The model in the snapshot's own project order, drift read at `now`.
    pub fn of(s: &Snapshot, now: Timestamp) -> Self {
        Self::of_ordered(s, &[], now)
    }

    /// With this person's own project order (MOD-38).
    pub fn of_ordered(s: &Snapshot, order: &[String], now: Timestamp) -> Self {
        let open_in = |id: &str| {
            s.tasks
                .iter()
                .filter(|t| t.bucket_id == id && t.deleted_at.is_none() && t.category().is_open())
                .count()
        };
        let drift_in = |id: &str| {
            s.tasks
                .iter()
                .filter(|t| t.bucket_id == id && t.deleted_at.is_none() && is_drifted(t, now))
                .count()
        };
        let project = |b: &Bucket| RailProject {
            id: b.id.clone(),
            name: b.name.clone(),
            color: bucket_dot_color(b.color.as_deref()),
            open: open_in(&b.id),
            drift: drift_in(&b.id),
        };
        // A soft-deleted project has no row (`derived::live_buckets_of`).
        let live: Vec<Bucket> = s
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
        let open_ids: HashSet<&str> = s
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

    /// A place row's count (0: none drawn).
    pub fn place_count(&self, place: &str) -> usize {
        match place {
            "inbox" => self.inbox_open,
            "today" => self.focus_open,
            "mine" => self.mine_open,
            "all" => self.all_open,
            _ => 0,
        }
    }

    /// Every project row, loose first, then each area's (folded or not).
    pub fn projects(&self) -> impl Iterator<Item = &RailProject> {
        self.loose
            .iter()
            .chain(self.areas.iter().flat_map(|a| a.projects.iter()))
    }
}

/// A stored label colour as the hue the primitives draw.
pub fn label_hue(color: LabelColor) -> AvatarHue {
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

/// A place row's icon.
pub fn icon_of(place: &str) -> IconName {
    match place {
        "inbox" => IconName::Inbox,
        "today" => IconName::ListChecks,
        "upcoming" => IconName::CalendarDays,
        "mine" => IconName::UserRound,
        _ => IconName::Layers,
    }
}

/// A count as the row draws it.
pub fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

/// What a task dropped on a rail row does (NT-33): Some(target) for a row that takes drops,
/// Some(None) for one that swallows them (the Inbox), None for a row that is no drop zone
/// (Upcoming, All). `row` is a place or a project id.
pub fn drop_target_of(row: &str) -> Option<Option<RailDropTarget>> {
    match row {
        "inbox" => Some(None),
        "today" => Some(Some(RailDropTarget::Queue)),
        "mine" => Some(Some(RailDropTarget::Mine)),
        "upcoming" | "all" => None,
        id => Some(Some(RailDropTarget::Bucket(id.to_string()))),
    }
}
