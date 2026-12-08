//! Saved views (`views.ts` + `view-row.ts`, TV-U8, NT-44): the pure rules. A view is a name over
//! a base place (All, My tasks, Upcoming or one project), the Filter's conditions and the Display
//! choices. In the sidebar (and Pinned) a view is the selection `view:<id>`.

use std::cmp::Ordering;

use moduo_contracts::vocab::{TaskViewScope, TasksRole};
use serde_json::{json, Value};

use crate::display::{sanitize_tasks_view, tasks_view_defaults, RowPreset, TasksViewPrefs};
use crate::filters::{NONE_VALUE, WAITING_ANY};

/// A saved view as the app holds it (`TaskView`).
#[derive(Clone, Debug, PartialEq)]
pub struct TaskView {
    pub id: String,
    pub workspace_id: String,
    /// Who made it: only they change it.
    pub owner_id: String,
    pub name: String,
    pub scope: TaskViewScope,
    /// A project view's project.
    pub project_id: Option<String>,
    /// As stored; read through `view_prefs_of`.
    pub filters: Value,
    pub display: Value,
    pub shared: bool,
    pub position: f64,
    /// The onboarding preset it was made from, if any.
    pub seed: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub deleted_at: Option<String>,
}

fn as_string(v: Option<&Value>) -> Option<String> {
    v.and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

/// A `task_views` row as the model (`taskViewFromRow`); None when it can't be read.
pub fn task_view_from_row(row: &Value) -> Option<TaskView> {
    let r = row.as_object()?;
    let id = as_string(r.get("id"))?;
    let workspace_id = as_string(r.get("workspace_id"))?;
    let owner_id = as_string(r.get("owner_id"))?;
    let name = as_string(r.get("name"))?;
    let scope = r
        .get("scope")
        .and_then(Value::as_str)
        .and_then(TaskViewScope::parse)?;
    let project_id = as_string(r.get("project_id"));
    if scope == TaskViewScope::Project && project_id.is_none() {
        return None;
    }
    let position = match r.get("position") {
        Some(Value::Number(n)) => n.as_f64(),
        Some(Value::String(s)) => {
            let t = s.trim();
            if t.is_empty() {
                Some(0.0)
            } else {
                t.parse::<f64>().ok()
            }
        }
        Some(Value::Null) => Some(0.0),
        Some(Value::Bool(b)) => Some(if *b { 1.0 } else { 0.0 }),
        _ => None,
    }
    .filter(|p| p.is_finite())
    .unwrap_or(0.0);
    let or = |k: &str, d: Value| match r.get(k) {
        None | Some(Value::Null) => d,
        Some(v) => v.clone(),
    };
    Some(TaskView {
        id,
        workspace_id,
        owner_id,
        name,
        scope,
        project_id: if scope == TaskViewScope::Project {
            project_id
        } else {
            None
        },
        filters: or("filters", json!([])),
        display: or("display", json!({})),
        shared: r.get("shared") == Some(&Value::Bool(true)),
        position,
        seed: as_string(r.get("seed")),
        created_at: as_string(r.get("created_at")).unwrap_or_default(),
        updated_at: as_string(r.get("updated_at")).unwrap_or_default(),
        deleted_at: as_string(r.get("deleted_at")),
    })
}

// ── the selection ───────────────────────────────────────────────────────────

const VIEW_PREFIX: &str = "view:";

/// The sidebar selection (and the Pinned entry) for a view.
pub fn view_selection(id: &str) -> String {
    format!("{VIEW_PREFIX}{id}")
}

/// The view a selection (or a Pinned entry) names, else None.
pub fn view_id_of(sel: Option<&str>) -> Option<String> {
    sel?.strip_prefix(VIEW_PREFIX)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

/// The place a view looks at: "all", "mine", "upcoming" or a project id.
pub fn view_place(view: &TaskView) -> String {
    match view.scope {
        TaskViewScope::Project => view.project_id.clone().unwrap_or_else(|| "all".into()),
        s => s.as_str().to_owned(),
    }
}

/// What a place saves as, or None where views aren't saved.
pub fn view_scope_of(
    place: &str,
    project_ids: &[String],
) -> Option<(TaskViewScope, Option<String>)> {
    match place {
        "all" => Some((TaskViewScope::All, None)),
        "mine" => Some((TaskViewScope::Mine, None)),
        "upcoming" => Some((TaskViewScope::Upcoming, None)),
        _ if project_ids.iter().any(|p| p == place) => {
            Some((TaskViewScope::Project, Some(place.to_owned())))
        }
        _ => None,
    }
}

// ── Filter and Display ──────────────────────────────────────────────────────

/// A view's Filter and Display through its place's own sanitiser and defaults.
pub fn view_prefs_of(view: &TaskView, rows: RowPreset) -> TasksViewPrefs {
    let place = view_place(view);
    let mut raw = match &view.display {
        Value::Object(m) => m.clone(),
        _ => Default::default(),
    };
    raw.insert("filters".into(), view.filters.clone());
    sanitize_tasks_view(
        &Value::Object(raw),
        &tasks_view_defaults(&place, None, Some(rows), None),
        &place,
    )
}

/// A new view's starting Filter and Display: a blank view over All (MOD-142).
pub fn new_view_prefs(rows: RowPreset) -> TasksViewPrefs {
    let place = "all";
    sanitize_tasks_view(
        &json!({ "filters": [] }),
        &tasks_view_defaults(place, None, Some(rows), None),
        place,
    )
}

/// What a view stores for the page's Filter and Display: (filters, display).
pub fn view_payload(prefs: &TasksViewPrefs) -> (Value, Value) {
    (
        Value::Array(prefs.filters.clone()),
        serde_json::to_value(&prefs.display).unwrap_or_else(|_| json!({})),
    )
}

/// Whether two Filter + Display states say the same thing (key order doesn't count).
pub fn same_prefs(a: &TasksViewPrefs, b: &TasksViewPrefs) -> bool {
    a.to_json() == b.to_json()
}

// ── the sidebar's order ─────────────────────────────────────────────────────

/// The Views group: yours in your order, then the ones shared with you by name.
pub fn sidebar_views(views: &[TaskView], me: Option<&str>) -> Vec<TaskView> {
    let live = views.iter().filter(|v| v.deleted_at.is_none());
    let (mut mine, mut shared): (Vec<TaskView>, Vec<TaskView>) =
        live.cloned().partition(|v| Some(v.owner_id.as_str()) == me);
    mine.sort_by(|a, b| {
        a.position
            .partial_cmp(&b.position)
            .unwrap_or(Ordering::Equal)
            .then_with(|| a.created_at.cmp(&b.created_at))
    });
    shared.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then_with(|| a.name.cmp(&b.name))
            .then_with(|| a.id.cmp(&b.id))
    });
    mine.extend(shared);
    mine
}

/// A name not taken yet among these views: "Waiting", "Waiting 2", …
pub fn free_view_name(name: &str, views: &[TaskView]) -> String {
    let trimmed = name.trim();
    let base = if trimmed.is_empty() {
        "Untitled view"
    } else {
        trimmed
    };
    let taken: std::collections::HashSet<String> =
        views.iter().map(|v| v.name.to_lowercase()).collect();
    if !taken.contains(&base.to_lowercase()) {
        return base.to_owned();
    }
    for n in 2..1000 {
        let next = format!("{base} {n}");
        if !taken.contains(&next.to_lowercase()) {
            return next;
        }
    }
    base.to_owned()
}

// ── seeded views ────────────────────────────────────────────────────────────

/// A seeded view: its key, name, place (never a project) and what it shows.
#[derive(Clone, Debug, PartialEq)]
pub struct SeedView {
    pub seed: String,
    pub name: String,
    pub scope: TaskViewScope,
    /// Stored filter conditions.
    pub filters: Vec<Value>,
    /// A partial Display object.
    pub display: Value,
}

fn cond(dimension: &str, operator: &str, values: &[&str]) -> Value {
    json!({ "dimension": dimension, "operator": operator, "values": values })
}

fn seed(key: &str) -> SeedView {
    let (name, scope, filters, display) = match key {
        "today" => (
            "Today",
            TaskViewScope::Mine,
            vec![cond("due", "any_of", &["today", "earlier"])],
            json!({}),
        ),
        "this_week" => (
            "This week",
            TaskViewScope::Mine,
            vec![cond("due", "is", &["week"])],
            json!({}),
        ),
        "waiting" => (
            "Waiting",
            TaskViewScope::All,
            vec![cond("waiting", "is", &[WAITING_ANY])],
            json!({}),
        ),
        "due_this_week" => (
            "Due this week",
            TaskViewScope::All,
            vec![cond("due", "is", &["week"])],
            json!({ "order": "due" }),
        ),
        "waiting_on_people" => (
            "Waiting on people",
            TaskViewScope::All,
            vec![cond("waiting", "is", &["person"])],
            json!({}),
        ),
        "waiting_on_client" => (
            "Waiting on client",
            TaskViewScope::All,
            vec![cond("waiting", "any_of", &["email", "text"])],
            json!({}),
        ),
        "pipeline" => (
            "Pipeline",
            TaskViewScope::All,
            vec![],
            json!({ "layout": "board", "boardGroup": "status" }),
        ),
        "publish_dates" => (
            "Publish dates",
            TaskViewScope::All,
            vec![cond("due", "is_not", &[NONE_VALUE])],
            json!({ "group": "date", "order": "due" }),
        ),
        _ => (
            "Done last week",
            TaskViewScope::All,
            vec![
                cond("status", "is", &["done"]),
                cond("completed", "is", &["last_week"]),
            ],
            json!({ "completed": "all" }),
        ),
    };
    SeedView {
        seed: key.to_owned(),
        name: name.to_owned(),
        scope,
        filters,
        display,
    }
}

/// The views a role starts with (`ROLE_SEED_VIEWS`), keys in sidebar order.
pub fn role_seed_views(role: TasksRole) -> &'static [&'static str] {
    match role {
        TasksRole::Student => &["today"],
        TasksRole::Developer => &["this_week"],
        // AO-5: agent's choice, like the student's (views.ts ROLE_SEED_VIEWS).
        TasksRole::Personal => &["today"],
        TasksRole::Founder => &["waiting_on_people"],
        TasksRole::ClientWork => &["waiting_on_client"],
        TasksRole::Creator => &["pipeline", "publish_dates"],
    }
}

/// Every person's: "Done last week" (AC4.8).
pub const EVERYONE_SEED_VIEWS: &[&str] = &["done_last_week"];

/// The views to seed for someone: their role's (none without one), then everyone's.
pub fn seed_views_for(role: Option<TasksRole>) -> Vec<SeedView> {
    role.map(role_seed_views)
        .unwrap_or(&[])
        .iter()
        .chain(EVERYONE_SEED_VIEWS)
        .map(|k| seed(k))
        .collect()
}

/// What decides whether to seed now (`shouldSeedViews`'s input).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct SeedGate {
    pub prefs_ready: bool,
    pub reached_server: bool,
    pub onboarding_decided: bool,
    pub seeded_already: bool,
}

/// Seed once per person and workspace, after prefs and the server answered and onboarding decided.
pub fn should_seed_views(g: SeedGate) -> bool {
    g.prefs_ready && g.reached_server && g.onboarding_decided && !g.seeded_already
}
