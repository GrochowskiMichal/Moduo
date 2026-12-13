//! The Tasks sidebar's project rules (`sidebar.ts`, TV-U6, specs/tasks-v3.md §3 + §15): colour
//! dots, areas and their projects, each person's own project order (MOD-38), what deleting or
//! archiving a project will do, and what a delete shows before the server answers. Also the
//! archive split (`lib/bucket-rows.ts` `splitArchived`) and the remembered collapsed groups
//! (`bucket-rail.tsx` `parseCollapsedSections`). Pure: the rail only draws what this answers.
//!
//! The trap: a project filed under an area the reader doesn't hold (deleted, or not visible) must
//! still show, with the area-less ones; and an area with no project shows too (it was made on
//! purpose). Both fall out of `sidebar_groups`, so every reader goes through it.

use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use moduo_contracts::model::{Area, Bucket, Task};
use moduo_contracts::vocab::LabelColor;

use crate::order::project::ProjectDrop;

// ── colours ─────────────────────────────────────────────────────────────────

/// The sidebar dot's hue: the project's (or area's) colour, else neutral gray.
pub fn bucket_dot_color(color: Option<&str>) -> LabelColor {
    color.map_or(LabelColor::Gray, LabelColor::normalize)
}

/// What a Colour pick stores: neutral is "no colour", so it follows the default.
pub fn stored_bucket_color(color: LabelColor) -> Option<&'static str> {
    (color != LabelColor::Gray).then(|| color.as_str())
}

/// One entry of the Colour menu.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BucketColorOption {
    pub value: LabelColor,
    pub label: String,
}

/// The Colour menu: neutral first (the default), then the label hues.
pub fn bucket_color_options() -> Vec<BucketColorOption> {
    let mut out = vec![BucketColorOption {
        value: LabelColor::Gray,
        label: "Neutral".into(),
    }];
    for &value in LabelColor::ALL.iter().filter(|c| **c != LabelColor::Gray) {
        let word = value.as_str();
        let mut label = word[..1].to_uppercase();
        label.push_str(&word[1..]);
        out.push(BucketColorOption { value, label });
    }
    out
}

// ── areas and their projects (REPLAN 14–15) ─────────────────────────────────

fn by_area_position(a: &Area, b: &Area) -> Ordering {
    a.position
        .partial_cmp(&b.position)
        .unwrap_or(Ordering::Equal)
        .then_with(|| a.id.cmp(&b.id))
}

/// The project's area, when it is one of the live areas the reader holds.
fn area_key<'a>(project: &'a Bucket, area_ids: &HashSet<&str>) -> Option<&'a str> {
    project
        .area_id
        .as_ref()
        .and_then(|a| a.as_deref())
        .filter(|id| area_ids.contains(id))
}

/// An area and its projects, as the rail lists them.
#[derive(Clone, Debug, PartialEq)]
pub struct SidebarArea {
    pub area: Area,
    pub projects: Vec<Bucket>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct SidebarGroups {
    pub loose: Vec<Bucket>,
    pub areas: Vec<SidebarArea>,
}

/// Projects in one person's own order (MOD-38): the ones they've placed, as they placed them,
/// then the rest in the workspace's order.
pub fn order_projects(projects: &[Bucket], order: &[String]) -> Vec<Bucket> {
    let rank: HashMap<&str, usize> = order
        .iter()
        .enumerate()
        .map(|(i, id)| (id.as_str(), i))
        .collect();
    let mut out = projects.to_vec();
    out.sort_by(
        |a, b| match (rank.get(a.id.as_str()), rank.get(b.id.as_str())) {
            (Some(ra), Some(rb)) => ra.cmp(rb),
            (Some(_), None) => Ordering::Less,
            (None, Some(_)) => Ordering::Greater,
            (None, None) => a.position.cmp(&b.position),
        },
    );
    out
}

/// The workspace block's project rows: projects without an area first, then each live area in its
/// order with its projects, each list in the reader's own order. The Inbox never shows here.
pub fn sidebar_groups(projects: &[Bucket], areas: &[Area], order: &[String]) -> SidebarGroups {
    let mut live = areas.to_vec();
    live.sort_by(by_area_position);
    let ids: HashSet<&str> = live.iter().map(|a| a.id.as_str()).collect();
    let user: Vec<Bucket> = projects.iter().filter(|p| !p.is_system).cloned().collect();
    let sorted = order_projects(&user, order);
    let loose = sorted
        .iter()
        .filter(|p| area_key(p, &ids).is_none())
        .cloned()
        .collect();
    let areas = live
        .iter()
        .map(|area| SidebarArea {
            area: area.clone(),
            projects: sorted
                .iter()
                .filter(|p| area_key(p, &ids) == Some(area.id.as_str()))
                .cloned()
                .collect(),
        })
        .collect();
    SidebarGroups { loose, areas }
}

/// The projects top to bottom as the reader's sidebar lists them (Filter → Project, MOD-141).
pub fn sidebar_projects(projects: &[Bucket], areas: &[Area], order: &[String]) -> Vec<Bucket> {
    let g = sidebar_groups(projects, areas, order);
    let mut out = g.loose;
    out.extend(g.areas.into_iter().flat_map(|a| a.projects));
    out
}

/// A project dropped on another one (MOD-38): the reader's new order of every project, the
/// dragged one after the target when moving down within one area and before it otherwise, and
/// the area it lands in. A drop into another area needs `can_edit`. `None` when nothing would
/// change, or the drop isn't allowed.
pub fn project_order_drop(
    projects: &[Bucket],
    areas: &[Area],
    order: &[String],
    active_id: &str,
    over_id: &str,
    can_edit: bool,
) -> Option<ProjectDrop> {
    if active_id == over_id {
        return None;
    }
    let g = sidebar_groups(projects, areas, order);
    let mut lists = vec![g.loose];
    lists.extend(g.areas.into_iter().map(|a| a.projects));
    let list_of = |id: &str| lists.iter().position(|l| l.iter().any(|b| b.id == id));
    let (from, to) = (list_of(active_id)?, list_of(over_id)?);
    if from != to && !can_edit {
        return None;
    }
    let shown: Vec<String> = lists.iter().flatten().map(|b| b.id.clone()).collect();
    let at_of = |id: &str| shown.iter().position(|s| s == id);
    let after = from == to && at_of(active_id) < at_of(over_id);
    let mut rest: Vec<String> = shown.into_iter().filter(|id| id != active_id).collect();
    let at = rest.iter().position(|id| id == over_id).unwrap_or(0) + usize::from(after);
    rest.insert(at, active_id.to_string());
    let ids: HashSet<&str> = areas.iter().map(|a| a.id.as_str()).collect();
    let area_id = projects
        .iter()
        .find(|b| b.id == over_id)
        .and_then(|b| area_key(b, &ids))
        .map(str::to_string);
    Some(ProjectDrop {
        order: rest,
        area_id,
        area_changed: from != to,
    })
}

/// Which way "Move up" / "Move down" goes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AreaMove {
    Up,
    Down,
}

/// The area to follow after a move (`Some(None)`: first); `None` when it can't move.
pub fn area_move_after(
    areas: &[Area],
    area_id: &str,
    direction: AreaMove,
) -> Option<Option<String>> {
    let mut list = areas.to_vec();
    list.sort_by(by_area_position);
    let i = list.iter().position(|a| a.id == area_id)?;
    match direction {
        AreaMove::Up if i == 0 => None,
        AreaMove::Up => Some((i >= 2).then(|| list[i - 2].id.clone())),
        AreaMove::Down if i + 1 == list.len() => None,
        AreaMove::Down => Some(Some(list[i + 1].id.clone())),
    }
}

// ── what deleting or archiving a project will do (REPLAN 78) ────────────────

fn is_closed(t: &Task) -> bool {
    t.category().is_closed()
}

/// Each task of a project and the top of its tree (a subtask whose parent sits elsewhere is its
/// own top), as the server's delete plans it.
struct Trees<'a> {
    in_project: Vec<&'a Arc<Task>>,
    by_id: HashMap<&'a str, &'a Arc<Task>>,
    open: HashSet<&'a str>,
}

impl<'a> Trees<'a> {
    fn of(tasks: &'a [Arc<Task>], project_id: &str) -> Self {
        let in_project: Vec<&Arc<Task>> = tasks
            .iter()
            .filter(|t| t.bucket_id == project_id && t.deleted_at.is_none())
            .collect();
        let by_id: HashMap<&str, &Arc<Task>> =
            in_project.iter().map(|t| (t.id.as_str(), *t)).collect();
        let mut trees = Self {
            in_project,
            by_id,
            open: HashSet::new(),
        };
        let open: HashSet<&str> = trees
            .in_project
            .iter()
            .filter(|t| !is_closed(t))
            .map(|t| trees.root_of(t))
            .collect();
        trees.open = open;
        trees
    }

    fn root_of(&self, t: &'a Task) -> &'a str {
        match t.parent_id.as_deref() {
            Some(p) if self.by_id.contains_key(p) => self.by_id[p].id.as_str(),
            _ => t.id.as_str(),
        }
    }

    fn owner_of_root(&self, t: &'a Task) -> Option<&'a str> {
        self.by_id
            .get(self.root_of(t))
            .and_then(|r| r.assignee_id.as_deref())
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ProjectDeleteSummary {
    /// Tasks that go to an Inbox (every task in a tree with open work).
    pub moving: usize,
    /// …of which land in yours (unassigned, or yours).
    pub to_you: usize,
    /// Finished tasks that go to Recently deleted with the project.
    pub finished: usize,
}

/// What a delete will do, as the confirm says it.
pub fn project_delete_summary(
    tasks: &[Arc<Task>],
    project_id: &str,
    user_id: Option<&str>,
) -> ProjectDeleteSummary {
    let trees = Trees::of(tasks, project_id);
    let (mut moving, mut to_you) = (0, 0);
    for t in &trees.in_project {
        if !trees.open.contains(trees.root_of(t)) {
            continue;
        }
        moving += 1;
        let owner = trees.owner_of_root(t);
        if owner.is_none() || owner == user_id {
            to_you += 1;
        }
    }
    ProjectDeleteSummary {
        moving,
        to_you,
        finished: trees.in_project.len() - moving,
    }
}

/// The open work an archive asks about: every unfinished task, and the tops of them to move.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct OpenWork {
    pub open: Vec<Arc<Task>>,
    pub tops: Vec<Arc<Task>>,
}

pub fn project_open_work(tasks: &[Arc<Task>], project_id: &str) -> OpenWork {
    let trees = Trees::of(tasks, project_id);
    let open: Vec<Arc<Task>> = trees
        .in_project
        .iter()
        .filter(|t| !is_closed(t))
        .map(|t| (*t).clone())
        .collect();
    let open_ids: HashSet<&str> = open.iter().map(|t| t.id.as_str()).collect();
    let tops = open
        .iter()
        .filter(|t| !t.parent_id.as_deref().is_some_and(|p| open_ids.contains(p)))
        .cloned()
        .collect();
    OpenWork { open, tops }
}

/// A delete as shown before the server answers.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ProjectDeletePlan {
    pub to_inbox: Vec<String>,
    pub gone: Vec<String>,
}

/// An open tree whose top task is yours or unassigned lands in your Inbox; every other task
/// leaves. The server applies the same rule and its answer replaces this.
pub fn project_delete_plan(
    tasks: &[Arc<Task>],
    project_id: &str,
    inbox_id: Option<&str>,
    user_id: Option<&str>,
) -> ProjectDeletePlan {
    let trees = Trees::of(tasks, project_id);
    let mut plan = ProjectDeletePlan::default();
    for t in &trees.in_project {
        let owner = trees.owner_of_root(t);
        let yours = owner.is_none() || owner == user_id;
        if trees.open.contains(trees.root_of(t)) && inbox_id.is_some() && yours {
            plan.to_inbox.push(t.id.clone());
        } else {
            plan.gone.push(t.id.clone());
        }
    }
    plan
}

// ── archive filtering (U6-4) ────────────────────────────────────────────────

/// Live projects and their tasks, with archived ones apart. Never the Inbox.
#[derive(Clone, Debug, Default)]
pub struct ArchiveSplit {
    pub buckets: Arc<Vec<Bucket>>,
    pub tasks: Arc<Vec<Arc<Task>>>,
    pub archived_buckets: Arc<Vec<Bucket>>,
    pub archived_tasks: Arc<Vec<Arc<Task>>>,
}

/// Sets archived projects and their tasks apart. With nothing archived the same lists come back
/// (readers compare by identity).
pub fn split_archived(buckets: &Arc<Vec<Bucket>>, tasks: &Arc<Vec<Arc<Task>>>) -> ArchiveSplit {
    let archived: HashSet<&str> = buckets
        .iter()
        .filter(|b| b.archived_at.is_some() && !b.is_system)
        .map(|b| b.id.as_str())
        .collect();
    if archived.is_empty() {
        return ArchiveSplit {
            buckets: buckets.clone(),
            tasks: tasks.clone(),
            ..ArchiveSplit::default()
        };
    }
    let (arch_b, live_b): (Vec<Bucket>, Vec<Bucket>) = buckets
        .iter()
        .cloned()
        .partition(|b| archived.contains(b.id.as_str()));
    let (arch_t, live_t): (Vec<Arc<Task>>, Vec<Arc<Task>>) = tasks
        .iter()
        .cloned()
        .partition(|t| archived.contains(t.bucket_id.as_str()));
    ArchiveSplit {
        buckets: Arc::new(live_b),
        tasks: Arc::new(live_t),
        archived_buckets: Arc::new(arch_b),
        archived_tasks: Arc::new(arch_t),
    }
}

// ── collapse persistence (REPLAN 29e) ───────────────────────────────────────

/// The remembered collapsed groups (`area:<id>`, …); anything unreadable is none.
pub fn parse_collapsed_sections(raw: Option<&str>) -> Vec<String> {
    let Some(value) = raw.and_then(|r| serde_json::from_str::<serde_json::Value>(r).ok()) else {
        return Vec::new();
    };
    let mut out: Vec<String> = Vec::new();
    for v in value.as_array().into_iter().flatten() {
        if let Some(s) = v.as_str().filter(|s| !s.trim().is_empty()) {
            if !out.iter().any(|o| o == s) {
                out.push(s.to_string());
            }
        }
    }
    out
}
