//! Where Tasks opens and which place the centre shows (`default-view.ts`, REPLAN 30, DF-1), the
//! time-of-day slots kept for "Open at" (retired from the rail, its data stays until TV-D7), and
//! the My tasks scope (TV-D4).
//!
//! The traps this file exists for:
//!   - **A place is a string**: a fixed scope (`inbox`, `today`, `upcoming`, `mine`, `all`, the
//!     passing ones), a project id, or a saved view's `view:<id>`. A view is a selection, never a
//!     place the centre reads (`.claude/rules/tasks-ui.md`).
//!   - **While the data loads nothing counts as gone**, and a view counts as gone only once the
//!     server answered: a remembered place is never thrown away on a cold start.
//!   - **Passing places** (Won't do, Archived, Recently deleted, Templates, an unsaved view, an
//!     archived project) open when picked but are never remembered or reopened.

use std::sync::Arc;

use std::collections::{BTreeMap, HashMap};

use jiff::civil::DateTime;
use moduo_contracts::model::Task;
use moduo_contracts::vocab::{TaskStatus, TaskStatusCategory};

/// A time-of-day slot.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum TimeBlockSlot {
    Morning,
    Afternoon,
    Evening,
}

impl TimeBlockSlot {
    pub const ALL: [TimeBlockSlot; 3] = [Self::Morning, Self::Afternoon, Self::Evening];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Morning => "morning",
            Self::Afternoon => "afternoon",
            Self::Evening => "evening",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Morning => "Morning",
            Self::Afternoon => "Afternoon",
            Self::Evening => "Evening",
        }
    }
}

/// Slot → project. A project holds at most one slot.
pub type TimeBlockMap = BTreeMap<TimeBlockSlot, String>;

/// Hour ranges per slot (local time). Evening wraps midnight so coverage is total.
pub fn current_time_block_slot(now: DateTime) -> TimeBlockSlot {
    match now.hour() {
        5..=11 => TimeBlockSlot::Morning,
        12..=17 => TimeBlockSlot::Afternoon,
        _ => TimeBlockSlot::Evening,
    }
}

/// Assign `bucket_id` to `slot` (evicting its holder), or clear its slot with `None`.
pub fn set_bucket_time_block(
    map: &TimeBlockMap,
    bucket_id: &str,
    slot: Option<TimeBlockSlot>,
) -> TimeBlockMap {
    let mut next: TimeBlockMap = map
        .iter()
        .filter(|(_, id)| id.as_str() != bucket_id)
        .map(|(s, id)| (*s, id.clone()))
        .collect();
    if let Some(slot) = slot {
        next.insert(slot, bucket_id.to_string());
    }
    next
}

/// Project → slot, for per-row rendering.
pub fn time_block_by_bucket(map: &TimeBlockMap) -> HashMap<String, TimeBlockSlot> {
    map.iter().map(|(s, id)| (id.clone(), *s)).collect()
}

/// Only well-formed slot entries, read from storage.
pub fn sanitize_time_blocks(raw: &serde_json::Value) -> TimeBlockMap {
    let Some(obj) = raw.as_object() else {
        return TimeBlockMap::new();
    };
    TimeBlockSlot::ALL
        .iter()
        .filter_map(|slot| {
            obj.get(slot.as_str())
                .and_then(|v| v.as_str())
                .filter(|v| !v.is_empty())
                .map(|v| (*slot, v.to_string()))
        })
        .collect()
}

/// The rail places Tasks can reopen besides a project (REPLAN 30).
pub const REOPENABLE_SCOPES: [&str; 5] = ["inbox", "today", "upcoming", "mine", "all"];

/// The scopes the rail opens besides a project or a saved view.
pub const FIXED_SCOPES: [&str; 10] = [
    "inbox",
    "today",
    "upcoming",
    "mine",
    "all",
    "wontdo",
    "archived",
    "trash",
    "templates",
    "new-view",
];

pub struct ResolveParams<'a> {
    /// The place you had open last (a scope or a project id).
    pub last_bucket: Option<&'a str>,
    /// Every live project id (the Inbox's too).
    pub bucket_ids: &'a [String],
    pub inbox_id: Option<&'a str>,
    /// Where a first open goes (the role's first view, TV-U17); else the Inbox.
    pub first_open: Option<&'a str>,
}

fn reopenable(place: Option<&str>, bucket_ids: &[String]) -> bool {
    place.is_some_and(|p| {
        !p.is_empty() && (REOPENABLE_SCOPES.contains(&p) || bucket_ids.iter().any(|b| b == p))
    })
}

/// Where Tasks opens: where you left it when that's still there; a first open follows
/// onboarding; else the Inbox.
pub fn resolve_default_selection(p: &ResolveParams<'_>) -> String {
    let last = p.last_bucket.filter(|l| !l.is_empty());
    let place = if reopenable(last, p.bucket_ids) {
        last
    } else if last.is_none() && reopenable(p.first_open, p.bucket_ids) {
        p.first_open
    } else {
        None
    };
    match place {
        None => "inbox".into(),
        Some(place) if Some(place) == p.inbox_id => "inbox".into(),
        Some(place) => place.into(),
    }
}

/// Whether a place is remembered as where you left Tasks (never a passing place).
pub fn remembers_place(place: &str, archived_bucket_ids: &[String]) -> bool {
    if !FIXED_SCOPES.contains(&place) {
        return !archived_bucket_ids.iter().any(|a| a == place);
    }
    REOPENABLE_SCOPES.contains(&place)
}

pub struct EntryPlaceInput<'a> {
    /// The committed place (the web app's `?place=`).
    pub url: Option<&'a str>,
    /// The committed place is still the one Tasks opened with: a passing place doesn't reopen.
    pub reopening: bool,
    /// Where you left Tasks in this workspace, read once on open.
    pub last_bucket: Option<&'a str>,
    /// A device left in the retired "Plan · Focus" switch's Focus mode (TV-F7).
    pub legacy_mode: bool,
    pub first_view: Option<&'a str>,
    pub inbox_id: Option<&'a str>,
    /// Every live project id (not the Inbox's).
    pub bucket_ids: &'a [String],
    pub archived_bucket_ids: &'a [String],
    /// Saved views' selections (`view:<id>`).
    pub view_selections: &'a [String],
    /// The data has loaded: until then the committed place and memory are trusted.
    pub loaded: bool,
    /// The server answered at least once: only then is a missing view gone.
    pub reached_server: bool,
}

/// The place the centre shows (DF-1).
pub fn resolve_entry_place(input: &EntryPlaceInput<'_>) -> String {
    let remembered = if input.legacy_mode {
        Some("today")
    } else {
        input.last_bucket
    };
    let fallback = || {
        if input.loaded {
            let mut ids: Vec<String> = input.inbox_id.map(str::to_string).into_iter().collect();
            ids.extend(input.bucket_ids.iter().cloned());
            ids.extend(input.view_selections.iter().cloned());
            resolve_default_selection(&ResolveParams {
                last_bucket: remembered,
                bucket_ids: &ids,
                inbox_id: input.inbox_id,
                first_open: input.first_view,
            })
        } else {
            remembered.unwrap_or("inbox").to_string()
        }
    };
    let Some(url) = input.url.filter(|u| !u.is_empty()) else {
        return fallback();
    };
    if input.reopening && !remembers_place(url, input.archived_bucket_ids) {
        return fallback();
    }
    // Gone: a view once the server answered, a project once the data has.
    let gone = || {
        if input.reopening {
            fallback()
        } else {
            "inbox".to_string()
        }
    };
    let has = |list: &[String]| list.iter().any(|x| x == url);
    if url.starts_with("view:") {
        return if has(input.view_selections) || !input.reached_server {
            url.into()
        } else {
            gone()
        };
    }
    if FIXED_SCOPES.contains(&url) || !input.loaded {
        return url.into();
    }
    if Some(url) == input.inbox_id || has(input.bucket_ids) || has(input.archived_bucket_ids) {
        return url.into();
    }
    gone()
}

// ── My tasks (TV-D4) ────────────────────────────────────────────────────────

/// Tasks assigned to me across projects: Won't do and Backlog sit out, done ones stay.
pub fn my_tasks_scope(tasks: &[Arc<Task>], user_id: Option<&str>) -> Vec<Arc<Task>> {
    let Some(me) = user_id else {
        return Vec::new();
    };
    tasks
        .iter()
        .filter(|t| {
            t.assignee_id.as_deref() == Some(me)
                && t.status != TaskStatus::Archived
                && t.category() != TaskStatusCategory::Backlog
        })
        .cloned()
        .collect()
}

/// All: every project's tasks but the Inbox's (`allView`, `my-tasks.ts`).
pub fn all_scope(tasks: &[Arc<Task>], inbox_id: Option<&str>) -> Vec<Arc<Task>> {
    tasks
        .iter()
        .filter(|t| Some(t.bucket_id.as_str()) != inbox_id)
        .cloned()
        .collect()
}

/// All's project order (`allProjectOrder`, `my-tasks.ts`): area by area in the areas' order, each
/// keeping the projects' own order, then the projects in no known area.
pub fn all_project_order(
    buckets: &[moduo_contracts::model::Bucket],
    area_ids: &[String],
) -> Vec<String> {
    let area_of = |b: &moduo_contracts::model::Bucket| {
        b.area_id
            .as_ref()
            .and_then(|a| a.as_deref())
            .filter(|a| area_ids.iter().any(|k| k == a))
            .map(str::to_string)
    };
    let mut out: Vec<String> = Vec::with_capacity(buckets.len());
    for area in area_ids {
        out.extend(
            buckets
                .iter()
                .filter(|b| area_of(b).as_deref() == Some(area.as_str()))
                .map(|b| b.id.clone()),
        );
    }
    out.extend(
        buckets
            .iter()
            .filter(|b| area_of(b).is_none())
            .map(|b| b.id.clone()),
    );
    out
}

/// A project's quiet line in All (`allGroupSub`, `use-plan-scope.tsx`): its area and an On hold or
/// Done state, "· Product · On hold"; None with neither.
pub fn all_group_sub(
    bucket: &moduo_contracts::model::Bucket,
    areas: &[moduo_contracts::model::Area],
) -> Option<String> {
    use moduo_contracts::vocab::ProjectState;
    let area = bucket
        .area_id
        .as_ref()
        .and_then(|a| a.as_deref())
        .and_then(|id| areas.iter().find(|a| a.id == id))
        .map(|a| a.name.as_str());
    let state = match bucket.status {
        Some(ProjectState::OnHold) => Some("On hold"),
        Some(ProjectState::Done) => Some("Done"),
        _ => None,
    };
    let parts: Vec<&str> = area.into_iter().chain(state).collect();
    (!parts.is_empty()).then(|| format!("· {}", parts.join(" · ")))
}

/// Open (To do / In progress) tasks: a rail row's count.
pub fn open_count(tasks: &[Arc<Task>]) -> usize {
    tasks.iter().filter(|t| t.category().is_open()).count()
}

/// Places that group their rows by project.
pub fn groups_by_bucket(scope: &str) -> bool {
    matches!(scope, "all" | "mine" | "wontdo")
}
