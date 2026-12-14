//! Tasks' Filter (`filters.ts`, tasks-v2 §7, TV-U2, NT-30): the dimensions, a task's values on
//! each, the conditions a filter bar builds (is / is not / is any of, AND across dimensions), and
//! the rules around them (Archived, Done and Backlog brought back by Status, the capture seed).
//!
//! A UI builds its filter bar from [`TaskFilterDimension::ALL`] and [`task_filter_shape`] (the
//! operators a dimension offers and whether it takes several values), edits conditions with
//! [`toggle_filter_value`] / [`add_filter_value`], persists them through [`FilterCondition::to_json`] and
//! [`sanitize_task_filters`], and applies them with [`filter_tasks`] (or
//! [`crate::search::visible_tasks`] with a search query too).

use std::sync::Arc;

mod days;
mod status;

use std::collections::{HashMap, HashSet};

use jiff::ZonedDateTime;
use moduo_contracts::model::Task;
use moduo_contracts::vocab::PriorityLevel;
use serde_json::Value;

use crate::statuses::status_key_of;

pub use days::{
    completed_filter_values, days_left_in_week, due_filter_values, scheduled_filter_values,
    COMPLETED_FILTER_VALUES, DUE_FILTER_VALUES, SCHEDULED_FILTER_VALUES,
};
pub use status::{
    shows_archived, shows_backlog, shows_done, statuses_let_through, CategoryOf, StatusFilter,
};

/// The value for "nobody" / "no level" / "no tag" on a dimension.
pub const NONE_VALUE: &str = "none";
/// Project's value for the reader's own Inbox (MOD-141).
pub const INBOX_VALUE: &str = "inbox";
/// Waiting on's "anything" value: a task with at least one entry.
pub const WAITING_ANY: &str = "any";

/// is / is not / is any of. "is any of" is never picked by hand: a condition becomes it when a
/// second value joins under "is", and turns back into "is" at one value (`normalize_condition`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum FilterOperator {
    Is,
    IsNot,
    AnyOf,
}

impl FilterOperator {
    pub const ALL: [FilterOperator; 3] = [Self::Is, Self::IsNot, Self::AnyOf];

    /// The stored word.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Is => "is",
            Self::IsNot => "is_not",
            Self::AnyOf => "any_of",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|o| o.as_str() == s)
    }

    /// What the chip says (`FILTER_OPERATOR_LABEL`).
    pub fn label(self) -> &'static str {
        match self {
            Self::Is => "is",
            Self::IsNot => "is not",
            Self::AnyOf => "is any of",
        }
    }
}

macro_rules! dimensions {
    ($($v:ident = $word:literal, $label:literal);+ $(;)?) => {
        /// A Filter dimension (`TASK_FILTER_DIMENSIONS`), in the menu's order.
        #[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
        pub enum TaskFilterDimension { $($v),+ }

        impl TaskFilterDimension {
            pub const ALL: &'static [TaskFilterDimension] = &[$(Self::$v),+];

            /// The stored word.
            pub fn as_str(self) -> &'static str {
                match self { $(Self::$v => $word),+ }
            }

            pub fn parse(s: &str) -> Option<Self> {
                match s { $($word => Some(Self::$v),)+ _ => None }
            }

            /// The menu's label (`TASK_FILTER_LABELS`): "your", never "my" (MOD-137).
            pub fn label(self) -> &'static str {
                match self { $(Self::$v => $label),+ }
            }
        }
    };
}

dimensions! {
    Project = "project", "Project";
    Assignee = "assignee", "Assignee";
    Team = "team", "Team";
    Creator = "creator", "Creator";
    Tag = "tag", "Tag";
    Status = "status", "Status";
    Completed = "completed", "Completed";
    Priority = "priority", "Priority";
    Energy = "energy", "Energy";
    Due = "due", "Due date";
    Scheduled = "scheduled", "Scheduled";
    Queued = "queued", "In your Focus";
    Blocked = "blocked", "Blocked";
    Waiting = "waiting", "Waiting on";
    Recurring = "recurring", "Recurring";
    Subtasks = "subtasks", "Has subtasks";
    Attachments = "attachments", "Has attachments";
}

impl TaskFilterDimension {
    /// A yes/no dimension: one value ("yes" / "no") under "is" only.
    pub fn is_yes_no(self) -> bool {
        matches!(
            self,
            Self::Queued | Self::Blocked | Self::Recurring | Self::Subtasks | Self::Attachments
        )
    }

    /// The fixed values a dimension offers, where they don't come from the workspace (members,
    /// tags, projects, statuses do): the menu's options before labels.
    pub fn fixed_values(self) -> &'static [&'static str] {
        match self {
            Self::Priority => &["high", "medium", "low", NONE_VALUE],
            Self::Energy => &["high", "medium", "low", NONE_VALUE],
            Self::Due => DUE_FILTER_VALUES,
            Self::Scheduled => SCHEDULED_FILTER_VALUES,
            Self::Completed => COMPLETED_FILTER_VALUES,
            // Plus the kinds themselves, which come from the Waiting on vocabulary.
            Self::Waiting => &[WAITING_ANY, NONE_VALUE],
            d if d.is_yes_no() => &["yes", "no"],
            _ => &[],
        }
    }
}

/// The places where Filter offers Project (MOD-141): those showing more than one project.
pub fn offers_project_filter(place: &str) -> bool {
    matches!(place, "all" | "mine" | "upcoming" | "wontdo")
}

/// A dimension's shape without its options (`FilterDimension` minus options).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FilterShape {
    pub id: TaskFilterDimension,
    pub label: &'static str,
    /// The operators offered, the first the default; None: is / is not / is any of.
    pub operators: Option<Vec<FilterOperator>>,
    /// Whether more than one value can be picked.
    pub multiple: bool,
}

/// A dimension's shape (`taskFilterShape`): yes/no dimensions offer only "is", one value.
pub fn task_filter_shape(id: TaskFilterDimension) -> FilterShape {
    let yes_no = id.is_yes_no();
    FilterShape {
        id,
        label: id.label(),
        operators: yes_no.then(|| vec![FilterOperator::Is]),
        multiple: !yes_no,
    }
}

/// One active filter: plain data, stored as `{dimension, operator, values}`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FilterCondition {
    pub dimension: TaskFilterDimension,
    pub operator: FilterOperator,
    pub values: Vec<String>,
}

impl FilterCondition {
    /// The stored shape (what `sanitize_task_filters` reads back).
    pub fn to_json(&self) -> Value {
        serde_json::json!({
            "dimension": self.dimension.as_str(),
            "operator": self.operator.as_str(),
            "values": self.values,
        })
    }
}

fn allowed_operators(shape: &FilterShape) -> Vec<FilterOperator> {
    match &shape.operators {
        Some(ops) if !ops.is_empty() => ops.clone(),
        _ => FilterOperator::ALL.to_vec(),
    }
}

/// The operators the chip's menu offers for a value count (`operatorsFor`): "is" for one value
/// and "is any of" for several are one choice, so only the one that fits is listed.
pub fn operators_for(shape: &FilterShape, value_count: usize) -> Vec<FilterOperator> {
    let mut out = vec![];
    for op in allowed_operators(shape) {
        let fitted = fit(op, value_count);
        if !out.contains(&fitted) {
            out.push(fitted);
        }
    }
    out
}

fn fit(op: FilterOperator, count: usize) -> FilterOperator {
    match op {
        FilterOperator::Is if count > 1 => FilterOperator::AnyOf,
        FilterOperator::AnyOf if count <= 1 => FilterOperator::Is,
        op => op,
    }
}

/// A condition brought back to a valid shape, or None when it filters nothing
/// (`normalizeCondition`): values deduped, one kept on a single-pick dimension, an operator the
/// dimension doesn't offer replaced by its default, "is" / "is any of" fitted to the count.
pub fn normalize_condition(
    condition: &FilterCondition,
    shape: &FilterShape,
) -> Option<FilterCondition> {
    let mut values: Vec<String> = vec![];
    for v in &condition.values {
        if !values.contains(v) {
            values.push(v.clone());
        }
    }
    if !shape.multiple && values.len() > 1 {
        values = values.split_off(values.len() - 1);
    }
    if values.is_empty() {
        return None;
    }
    let offered = operators_for(shape, values.len());
    let fitted = fit(condition.operator, values.len());
    let operator = if offered.contains(&fitted) {
        fitted
    } else {
        *offered.first()?
    };
    Some(FilterCondition {
        dimension: shape.id,
        operator,
        values,
    })
}

/// Adds or removes one value on a dimension's condition, creating it (default operator) when
/// the dimension has none (`toggleFilterValue`). On a single-pick dimension a new value replaces.
pub fn toggle_filter_value(
    conditions: &[FilterCondition],
    dimension: TaskFilterDimension,
    value: &str,
) -> Vec<FilterCondition> {
    let shape = task_filter_shape(dimension);
    let mut out = conditions.to_vec();
    let Some(index) = conditions.iter().position(|c| c.dimension == dimension) else {
        let created = FilterCondition {
            dimension,
            operator: allowed_operators(&shape)[0],
            values: vec![value.to_string()],
        };
        out.extend(normalize_condition(&created, &shape));
        return out;
    };
    let current = &conditions[index];
    let has = current.values.iter().any(|v| v == value);
    let values = if !shape.multiple {
        if has {
            vec![]
        } else {
            vec![value.to_string()]
        }
    } else if has {
        current
            .values
            .iter()
            .filter(|v| *v != value)
            .cloned()
            .collect()
    } else {
        let mut v = current.values.clone();
        v.push(value.to_string());
        v
    };
    let next = FilterCondition {
        values,
        ..current.clone()
    };
    match normalize_condition(&next, &shape) {
        Some(n) => out[index] = n,
        None => {
            out.remove(index);
        }
    }
    out
}

/// Makes a dimension's condition include a value (a `#tag` or `@name` typed in search,
/// `addFilterValue`): never removes; an "is not" condition becomes "is" that value.
pub fn add_filter_value(
    conditions: &[FilterCondition],
    dimension: TaskFilterDimension,
    value: &str,
) -> Vec<FilterCondition> {
    let Some(index) = conditions.iter().position(|c| c.dimension == dimension) else {
        return toggle_filter_value(conditions, dimension, value);
    };
    let current = &conditions[index];
    if current.operator == FilterOperator::IsNot {
        let mut out = conditions.to_vec();
        let next = FilterCondition {
            dimension,
            operator: FilterOperator::Is,
            values: vec![value.to_string()],
        };
        if let Some(n) = normalize_condition(&next, &task_filter_shape(dimension)) {
            out[index] = n;
        }
        return out;
    }
    if current.values.iter().any(|v| v == value) {
        return conditions.to_vec();
    }
    toggle_filter_value(conditions, dimension, value)
}

/// A scope's stored filters read back (`sanitizeTaskFilters`): anything malformed or on a dimension
/// that no longer exists is dropped; values aren't checked (a tag that loads later still applies).
pub fn sanitize_task_filters(raw: &Value) -> Vec<FilterCondition> {
    let Some(items) = raw.as_array() else {
        return vec![];
    };
    let mut out = vec![];
    for item in items {
        let Some(obj) = item.as_object() else {
            continue;
        };
        let dimension = obj
            .get("dimension")
            .and_then(Value::as_str)
            .and_then(TaskFilterDimension::parse);
        let operator = obj
            .get("operator")
            .and_then(Value::as_str)
            .and_then(FilterOperator::parse);
        let (Some(dimension), Some(operator), Some(values)) = (
            dimension,
            operator,
            obj.get("values").and_then(Value::as_array),
        ) else {
            continue;
        };
        let condition = FilterCondition {
            dimension,
            operator,
            values: values
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect(),
        };
        out.extend(normalize_condition(
            &condition,
            &task_filter_shape(dimension),
        ));
    }
    out
}

/// What the matcher needs beyond the task row (`TaskFilterContext`), as data a UI fills from its
/// selectors. Ids missing from a map or set read as none / no / zero.
#[derive(Clone, Debug)]
pub struct TaskFilterContext {
    /// Now, in the reader's zone: days are its calendar days.
    pub now: ZonedDateTime,
    /// Time & region's week start, 0 = Sunday (TV-D14). Monday by default.
    pub week_starts_on: u8,
    /// Each task's tag ids.
    pub tag_ids: HashMap<String, Vec<String>>,
    /// Tasks in the reader's Focus queue.
    pub queued: HashSet<String>,
    pub blocked: HashSet<String>,
    pub with_subtasks: HashSet<String>,
    /// Live files per task; unknown (not loaded yet) counts as none.
    pub attachment_counts: HashMap<String, usize>,
    /// The kinds of each task's live Waiting on… entries.
    pub waiting_kinds: HashMap<String, Vec<String>>,
    /// The reader's own Inbox: its tasks read as Project `inbox`.
    pub inbox_id: Option<String>,
}

impl TaskFilterContext {
    pub fn new(now: ZonedDateTime) -> Self {
        TaskFilterContext {
            now,
            week_starts_on: 1,
            tag_ids: HashMap::new(),
            queued: HashSet::new(),
            blocked: HashSet::new(),
            with_subtasks: HashSet::new(),
            attachment_counts: HashMap::new(),
            waiting_kinds: HashMap::new(),
            inbox_id: None,
        }
    }
}

fn yes_no(on: bool) -> Vec<String> {
    vec![if on { "yes" } else { "no" }.to_string()]
}

fn or_none(v: Option<&str>) -> Vec<String> {
    vec![v.unwrap_or(NONE_VALUE).to_string()]
}

/// A task's values on one dimension (`taskFilterValues`): several for tags and date choices.
pub fn task_filter_values(
    task: &Task,
    dimension: TaskFilterDimension,
    ctx: &TaskFilterContext,
) -> Vec<String> {
    use TaskFilterDimension as D;
    match dimension {
        D::Project => {
            let inbox = ctx.inbox_id.as_deref().filter(|i| !i.is_empty());
            if inbox == Some(task.bucket_id.as_str()) {
                vec![INBOX_VALUE.into()]
            } else {
                vec![task.bucket_id.clone()]
            }
        }
        D::Assignee => or_none(task.assignee_id.as_deref()),
        D::Team => or_none(task.team_id.as_ref().and_then(|t| t.as_deref())),
        D::Creator => {
            if task.creator_unknown || task.creator_id.is_empty() {
                vec![]
            } else {
                vec![task.creator_id.clone()]
            }
        }
        D::Tag => match ctx.tag_ids.get(&task.id) {
            Some(ids) if !ids.is_empty() => ids.clone(),
            _ => vec![NONE_VALUE.into()],
        },
        D::Status => {
            let mut out = vec![status_key_of(task).as_str().to_string()];
            out.extend(task.status_id.clone());
            out
        }
        D::Priority => or_none(task.priority.map(PriorityLevel::as_str)),
        D::Energy => or_none(task.energy_level.map(|e| e.as_str())),
        D::Due => due_filter_values(task, &ctx.now, ctx.week_starts_on),
        D::Scheduled => scheduled_filter_values(task, &ctx.now, ctx.week_starts_on),
        D::Completed => completed_filter_values(task, &ctx.now, ctx.week_starts_on),
        D::Waiting => match ctx.waiting_kinds.get(&task.id) {
            Some(kinds) if !kinds.is_empty() => {
                let mut out = vec![WAITING_ANY.to_string()];
                for k in kinds {
                    if !out.contains(k) {
                        out.push(k.clone());
                    }
                }
                out
            }
            _ => vec![NONE_VALUE.into()],
        },
        D::Queued => yes_no(ctx.queued.contains(&task.id)),
        D::Blocked => yes_no(ctx.blocked.contains(&task.id)),
        D::Recurring => yes_no(task.recurrence.as_ref().is_some_and(|r| !r.is_null())),
        D::Subtasks => yes_no(ctx.with_subtasks.contains(&task.id)),
        D::Attachments => yes_no(ctx.attachment_counts.get(&task.id).copied().unwrap_or(0) > 0),
    }
}

/// Whether a task passes every condition (`matchesFilters`): is / is any of pass when they share a
/// value with the task's values; is not passes when they share none.
pub fn matches_filters(
    task: &Task,
    conditions: &[FilterCondition],
    ctx: &TaskFilterContext,
) -> bool {
    conditions.iter().all(|c| {
        let own = task_filter_values(task, c.dimension, ctx);
        let shared = c.values.iter().any(|v| own.contains(v));
        if c.operator == FilterOperator::IsNot {
            !shared
        } else {
            shared
        }
    })
}

/// The tasks that pass every condition, in their order (`filterTasks`).
pub fn filter_tasks(
    tasks: &[Arc<Task>],
    conditions: &[FilterCondition],
    ctx: &TaskFilterContext,
) -> Vec<Arc<Task>> {
    tasks
        .iter()
        .filter(|t| matches_filters(t, conditions, ctx))
        .cloned()
        .collect()
}

/// What New pre-fills inside a filtered scope (`CaptureSeed`, U2-5). Outer None: the filter names
/// nothing for that field; Some(None): Unassigned / No priority / the reader's Inbox.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct CaptureSeed {
    pub tag_ids: Vec<String>,
    pub assignee_id: Option<Option<String>>,
    pub priority: Option<Option<PriorityLevel>>,
    pub project_id: Option<Option<String>>,
}

/// The seed a filter gives (`captureSeed`): "is" gives its value, "is any of" its first, "is not"
/// nothing.
pub fn capture_seed(conditions: &[FilterCondition]) -> CaptureSeed {
    let mut seed = CaptureSeed::default();
    for c in conditions {
        if c.operator == FilterOperator::IsNot {
            continue;
        }
        let Some(first) = c.values.first() else {
            continue;
        };
        let none = first == NONE_VALUE;
        match c.dimension {
            TaskFilterDimension::Tag if !none => seed.tag_ids.push(first.clone()),
            TaskFilterDimension::Assignee => {
                seed.assignee_id = Some((!none).then(|| first.clone()));
            }
            TaskFilterDimension::Priority => {
                if none {
                    seed.priority = Some(None);
                } else if let Some(p) = PriorityLevel::parse(first) {
                    seed.priority = Some(Some(p));
                }
            }
            TaskFilterDimension::Project if !none => {
                seed.project_id = Some((first != INBOX_VALUE).then(|| first.clone()));
            }
            _ => {}
        }
    }
    seed
}

/// The project New files into under a Project filter (`seededProject`, MOD-141): the one it names when
/// the reader holds it; None leaves the capture's default (the reader's Inbox).
pub fn seeded_project(seed: &CaptureSeed, project_ids: &[String]) -> Option<String> {
    let id = seed.project_id.as_ref()?.as_ref()?;
    project_ids.contains(id).then(|| id.clone())
}
