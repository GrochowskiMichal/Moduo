//! What an export file becomes before anything is written (`plan.ts`, TV-U18, spec §15): one plan
//! per file — projects with their sections, the statuses their tasks use, and the tasks in order
//! (a parent before its subtasks) — plus what was left out and why. The readers make plans; the
//! preview shows one; the run writes it. Nothing here touches the network.

use std::collections::{BTreeMap, HashMap, HashSet};

use moduo_contracts::vocab::{PriorityLevel, TaskStatusCategory};

use super::sources::{source_label, ImportSource};
use crate::repeat::recurrence::RecurrenceRule;

pub use super::plan_words::{
    clean_tags, describe_notes, describe_skips, due_or_text, email_in, keep_comments, person_from,
    person_key, person_label, plan_people, skipped_total, suggest_assignees, FilePerson, Me,
    Member,
};

/// The biggest file read (a Trello board with its history runs large).
pub const IMPORT_MAX_BYTES: usize = 10 * 1024 * 1024;
/// The most tasks (subtasks included) one import writes.
pub const IMPORT_MAX_TASKS: usize = 2000;
/// The most comments kept on one task; older ones beyond it are left out.
pub const IMPORT_MAX_COMMENTS: usize = 20;

/// The server's limits on what a task carries.
const KEY_MAX: usize = 200;
const TITLE_MAX: usize = 500;
const DESCRIPTION_MAX: usize = 20000;
const NAME_MAX: usize = 120;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PlanStatus {
    /// The source's own name for it ("In review", a Trello list).
    pub name: String,
    pub category: TaskStatusCategory,
}

/// Someone an export names, in its own words. Matched in the app against what the member list
/// already shows the person importing, never looked up on the server.
#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct PlanPerson {
    pub name: Option<String>,
    pub email: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PlanComment {
    pub author: Option<String>,
    /// YYYY-MM-DD, when the export says.
    pub on: Option<String>,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq)]
pub struct PlanTask {
    /// The "imported from" key: the source's own id where it has one.
    pub key: String,
    pub parent_key: Option<String>,
    pub title: String,
    pub description: String,
    pub section: Option<String>,
    /// A name from the project's `statuses`; None: the category's first status.
    pub status: Option<String>,
    pub category: TaskStatusCategory,
    pub due_on: Option<String>,
    /// HH:MM, the wall clock it was due at.
    pub due_time: Option<String>,
    pub recurrence: Option<RecurrenceRule>,
    pub priority: Option<PriorityLevel>,
    /// In minutes, when the export gives time (not points).
    pub estimate_minutes: Option<i64>,
    pub tags: Vec<String>,
    pub assignee: Option<PlanPerson>,
    pub comments: Vec<PlanComment>,
}

impl PlanTask {
    /// A task with every field empty but these (`planTask`'s defaults; pass it to `plan_task`).
    pub fn new(key: &str, title: &str) -> Self {
        Self {
            key: key.into(),
            parent_key: None,
            title: title.into(),
            description: String::new(),
            section: None,
            status: None,
            category: TaskStatusCategory::Todo,
            due_on: None,
            due_time: None,
            recurrence: None,
            priority: None,
            estimate_minutes: None,
            tags: Vec::new(),
            assignee: None,
            comments: Vec::new(),
        }
    }
}

/// `planTask`: the title and key kept to the server's limits.
pub fn plan_task(mut t: PlanTask) -> PlanTask {
    t.title = clip_title(&t.title);
    t.key = key_of(&t.key);
    t
}

#[derive(Clone, Debug, PartialEq, Default)]
pub struct PlanProject {
    pub name: String,
    pub description: String,
    /// Section names, in order.
    pub sections: Vec<String>,
    /// The statuses the tasks use, in order (empty when the tasks use categories).
    pub statuses: Vec<PlanStatus>,
    /// Parents before their subtasks, in the export's order.
    pub tasks: Vec<PlanTask>,
}

/// Why a task stayed behind, in the order the preview names them.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum SkipReason {
    Archived,
    Untitled,
    Finished,
    OverLimit,
    ParentLeftOut,
}

/// What changed on the way in, in the order the preview says it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum NoteKind {
    /// A repeat Moduo can't keep: written into the description.
    RepeatAsText,
    /// A date the reader couldn't read: written into the description.
    DateAsText,
    /// Start dates have no place on a task.
    StartDropped,
    /// Subtasks of subtasks became subtasks of the top task.
    Flattened,
    /// Estimates in points, not time.
    EstimateDropped,
    /// Comments beyond IMPORT_MAX_COMMENTS on a task.
    CommentsDropped,
    /// Attachments stay in the source.
    AttachmentsDropped,
    /// Jira epics became sections.
    EpicAsSection,
}

pub type Skipped = BTreeMap<SkipReason, usize>;
pub type Notes = BTreeMap<NoteKind, usize>;

#[derive(Clone, Debug, PartialEq)]
pub struct ImportPlan {
    pub source: ImportSource,
    /// The run's name: the file's, or the board's.
    pub label: String,
    pub projects: Vec<PlanProject>,
    pub skipped: Skipped,
    pub notes: Notes,
}

pub fn empty_plan(source: ImportSource, label: &str) -> ImportPlan {
    let label = clip(label, NAME_MAX);
    ImportPlan {
        source,
        label: if label.is_empty() {
            source_label(source).into()
        } else {
            label
        },
        projects: Vec::new(),
        skipped: BTreeMap::new(),
        notes: BTreeMap::new(),
    }
}

pub fn bump<K: Ord>(into: &mut BTreeMap<K, usize>, kind: K, by: usize) {
    if by > 0 {
        *into.entry(kind).or_default() += by;
    }
}

/// Trimmed, and cut with "…" past `max` characters.
pub fn clip(text: &str, max: usize) -> String {
    let t = text.trim();
    if t.chars().count() <= max {
        return t.to_string();
    }
    let head: String = t.chars().take(max - 1).collect();
    format!("{}…", head.trim_end())
}

fn squeeze(t: &str) -> String {
    t.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn clip_title(t: &str) -> String {
    clip(&squeeze(t), TITLE_MAX)
}
pub fn clip_name(t: &str) -> String {
    clip(&squeeze(t), NAME_MAX)
}
pub fn clip_description(t: &str) -> String {
    clip(t, DESCRIPTION_MAX)
}

/// A source id as an import key (kept to the server's 200 characters).
pub fn key_of(value: &str) -> String {
    let v = value.trim();
    if v.chars().count() <= KEY_MAX {
        return v.to_string();
    }
    let head: String = v.chars().take(KEY_MAX - 13).collect();
    format!("{head}#{}", hash_text(v))
}

/// A short, stable hash (two FNV-1a passes over UTF-16 units, 12 hex digits): the web app's.
pub fn hash_text(text: &str) -> String {
    let units: Vec<u16> = text.encode_utf16().collect();
    let mut a: u32 = 0x811c_9dc5;
    let mut b: u32 = 0x0100_0193 ^ units.len() as u32;
    for (i, &c) in units.iter().enumerate() {
        let c = u32::from(c);
        a = (a ^ c).wrapping_mul(0x0100_0193);
        b = (b ^ c.wrapping_add(i as u32)).wrapping_mul(0x0100_0193);
    }
    format!("{a:08x}{b:08x}")[..12].to_string()
}

/// Find or add a project by name (any case); its index.
pub fn project_named(plan: &mut ImportPlan, name: &str) -> usize {
    let mut n = clip_name(name);
    if n.is_empty() {
        n = "Imported".into();
    }
    if let Some(i) = plan
        .projects
        .iter()
        .position(|p| p.name.to_lowercase() == n.to_lowercase())
    {
        return i;
    }
    plan.projects.push(PlanProject {
        name: n,
        ..PlanProject::default()
    });
    plan.projects.len() - 1
}

/// Add a section name once (any case); answers the name as kept.
pub fn add_section(project: &mut PlanProject, name: &str) -> Option<String> {
    let n = clip_name(name);
    if n.is_empty() {
        return None;
    }
    if let Some(found) = project
        .sections
        .iter()
        .find(|s| s.to_lowercase() == n.to_lowercase())
    {
        return Some(found.clone());
    }
    project.sections.push(n.clone());
    Some(n)
}

/// Add a status once (any case); answers the name as kept.
pub fn add_status(
    project: &mut PlanProject,
    name: &str,
    category: TaskStatusCategory,
) -> Option<String> {
    let n = clip_name(name);
    if n.is_empty() {
        return None;
    }
    if let Some(found) = project
        .statuses
        .iter()
        .find(|s| s.name.to_lowercase() == n.to_lowercase())
    {
        return Some(found.name.clone());
    }
    project.statuses.push(PlanStatus {
        name: n.clone(),
        category,
    });
    Some(n)
}

/// A source's priority word on Moduo's three levels; a level with no match of its own (Urgent,
/// Highest, Lowest) also keeps its word as a tag.
pub fn priority_of(word: &str) -> (Option<PriorityLevel>, Option<String>) {
    let w = word.trim().to_lowercase();
    match w.as_str() {
        "urgent" | "highest" | "critical" | "blocker" => (Some(PriorityLevel::High), Some(w)),
        "high" => (Some(PriorityLevel::High), None),
        "medium" | "normal" => (Some(PriorityLevel::Medium), None),
        "low" => (Some(PriorityLevel::Low), None),
        "lowest" | "trivial" => (Some(PriorityLevel::Low), Some(w)),
        _ => (None, None),
    }
}

/// A status name without spaces, quotes, dashes or underscores, in lower case.
pub(crate) fn squash(name: &str) -> String {
    name.trim()
        .to_lowercase()
        .chars()
        .filter(|c| !(c.is_whitespace() || matches!(c, '\'' | '’' | '_' | '-')))
        .collect()
}

/// A category from a status's name, when the name says it.
pub fn category_from_name(name: &str) -> Option<TaskStatusCategory> {
    use TaskStatusCategory as C;
    let n = squash(name);
    let is = |list: &[&str]| list.contains(&n.as_str());
    if is(&["backlog", "icebox", "someday", "ideas", "triage", "later"]) {
        return Some(C::Backlog);
    }
    if is(&[
        "todo",
        "open",
        "new",
        "unstarted",
        "selectedfordevelopment",
        "ready",
        "next",
        "planned",
    ]) {
        return Some(C::Todo);
    }
    if ["inprogress", "doing", "inreview", "review"]
        .iter()
        .any(|p| n.starts_with(p))
        || is(&["started", "active", "working", "blocked", "testing", "qa"])
    {
        return Some(C::InProgress);
    }
    if is(&[
        "done",
        "complete",
        "completed",
        "closed",
        "resolved",
        "shipped",
        "released",
        "finished",
    ]) {
        return Some(C::Done);
    }
    if is(&[
        "canceled",
        "cancelled",
        "wontdo",
        "wontfix",
        "duplicate",
        "rejected",
        "declined",
    ]) {
        return Some(C::WontDo);
    }
    None
}

/// Subtasks stay one level: a subtask of a subtask becomes a subtask of the top task, and one
/// whose parent isn't in the file becomes a task of its own. Parents go before their subtasks.
pub fn shape_project_tasks(notes: &mut Notes, project: &mut PlanProject) {
    let by_key: HashMap<String, (Option<String>, Option<String>)> = project
        .tasks
        .iter()
        .map(|t| (t.key.clone(), (t.parent_key.clone(), t.section.clone())))
        .collect();
    let top_of = |key: &str| -> String {
        let mut cur = key.to_string();
        let mut seen = HashSet::new();
        while let Some(parent) = by_key.get(&cur).and_then(|(p, _)| p.clone()) {
            if !by_key.contains_key(&parent) || !seen.insert(cur.clone()) {
                break;
            }
            cur = parent;
        }
        cur
    };
    for task in &mut project.tasks {
        let Some(parent) = task.parent_key.clone() else {
            continue;
        };
        if !by_key.contains_key(&parent) {
            task.parent_key = None;
            continue;
        }
        let top = top_of(&task.key);
        if top == task.key {
            task.parent_key = None;
            continue;
        }
        if top != parent {
            bump(notes, NoteKind::Flattened, 1);
        }
        task.section = by_key[&top].1.clone();
        task.parent_key = Some(top);
    }
    let mut children: HashMap<String, Vec<PlanTask>> = HashMap::new();
    let mut tops = Vec::new();
    for t in std::mem::take(&mut project.tasks) {
        match t.parent_key.clone() {
            Some(p) => children.entry(p).or_default().push(t),
            None => tops.push(t),
        }
    }
    for t in tops {
        let kids = children.remove(&t.key).unwrap_or_default();
        project.tasks.push(t);
        project.tasks.extend(kids);
    }
}

/// Shape every project of a plan, and drop the empty ones.
pub(crate) fn shape_all(plan: &mut ImportPlan) {
    for project in &mut plan.projects {
        shape_project_tasks(&mut plan.notes, project);
    }
    plan.projects.retain(|p| !p.tasks.is_empty());
}

/// A subtask lives where its parent does: one whose parent landed in another project moves there.
pub fn move_subtasks_to_parents(plan: &mut ImportPlan) {
    let mut home: HashMap<String, usize> = HashMap::new();
    for (i, p) in plan.projects.iter().enumerate() {
        for t in &p.tasks {
            home.insert(t.key.clone(), i);
        }
    }
    for i in 0..plan.projects.len() {
        let all = std::mem::take(&mut plan.projects[i].tasks);
        let mut moving = Vec::new();
        for t in all {
            let away = t
                .parent_key
                .as_ref()
                .and_then(|p| home.get(p))
                .is_some_and(|&h| h != i);
            if away {
                moving.push(t);
            } else {
                plan.projects[i].tasks.push(t);
            }
        }
        for mut t in moving {
            let target = home[t.parent_key.as_ref().expect("a subtask")];
            // Its status keeps its category in the new home.
            if let Some(name) = t.status.clone() {
                let found = plan.projects[i]
                    .statuses
                    .iter()
                    .find(|x| x.name == name)
                    .cloned();
                t.status =
                    found.and_then(|s| add_status(&mut plan.projects[target], &s.name, s.category));
            }
            home.insert(t.key.clone(), target);
            plan.projects[target].tasks.push(t);
        }
    }
}

/// Every task of a plan, projects in order.
pub fn plan_tasks(plan: &ImportPlan) -> Vec<&PlanTask> {
    plan.projects.iter().flat_map(|p| p.tasks.iter()).collect()
}

/// The two choices before importing.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct PlanChoice {
    /// Bring tasks that are done or won't do in the source.
    pub include_finished: bool,
    /// The category each status ends up in, by project name then status name.
    pub categories: HashMap<String, HashMap<String, TaskStatusCategory>>,
}

fn finished(c: TaskStatusCategory) -> bool {
    matches!(c, TaskStatusCategory::Done | TaskStatusCategory::WontDo)
}

/// The plan as it will be written: finished tasks left out unless chosen, the statuses' confirmed
/// categories applied, and the task limit kept. Pure: the preview and the run read the same answer.
pub fn choose_plan(plan: &ImportPlan, choice: &PlanChoice) -> ImportPlan {
    let mut skipped = plan.skipped.clone();
    let mut kept = 0;
    let empty = HashMap::new();
    let mut projects = Vec::new();
    for project in &plan.projects {
        let confirmed = choice.categories.get(&project.name).unwrap_or(&empty);
        let statuses: Vec<PlanStatus> = project
            .statuses
            .iter()
            .map(|s| PlanStatus {
                name: s.name.clone(),
                category: confirmed.get(&s.name).copied().unwrap_or(s.category),
            })
            .collect();
        let mut out = Vec::new();
        let mut left = HashSet::new();
        for t in &project.tasks {
            let category = t
                .status
                .as_ref()
                .and_then(|n| statuses.iter().find(|s| &s.name == n))
                .map_or(t.category, |s| s.category);
            let reason = if t.parent_key.as_ref().is_some_and(|p| left.contains(p)) {
                Some(SkipReason::ParentLeftOut)
            } else if !choice.include_finished && finished(category) {
                Some(SkipReason::Finished)
            } else if kept >= IMPORT_MAX_TASKS {
                Some(SkipReason::OverLimit)
            } else {
                None
            };
            if let Some(r) = reason {
                left.insert(t.key.clone());
                bump(&mut skipped, r, 1);
                continue;
            }
            kept += 1;
            out.push(PlanTask {
                category,
                ..t.clone()
            });
        }
        let used: HashSet<&String> = out.iter().filter_map(|t| t.status.as_ref()).collect();
        let statuses = statuses
            .iter()
            .filter(|s| used.contains(&s.name))
            .cloned()
            .collect();
        if !out.is_empty() {
            projects.push(PlanProject {
                statuses,
                tasks: out,
                ..project.clone()
            });
        }
    }
    ImportPlan {
        projects,
        skipped,
        ..plan.clone()
    }
}

/// How many tasks a plan's file has that are finished (for the preview's switch).
pub fn finished_count(plan: &ImportPlan) -> usize {
    plan_tasks(plan)
        .iter()
        .filter(|t| finished(t.category))
        .count()
}
