//! The pane's crumbs and property rows (`task-detail-header.tsx` :156-204,
//! `task-detail-properties.tsx` :166-248) as facts: each value with its icon (status glyph,
//! assignee avatar, priority and energy bars, the due calendar), the menu it opens, its words
//! and its label; tags as chips with a "+"; the quiet "+ Scheduled · Reminder +3" line naming
//! what fits (`detail-properties.ts`, `add-property-line.tsx` :98-123).

use moduo_contracts::model::Task;
use moduo_contracts::vocab::{EnergyLevel, LabelColor, PriorityLevel, TaskStatusCategory};
use moduo_tasks_core::estimate_of;
use moduo_tasks_core::sidebar::bucket_dot_color;
use moduo_tasks_store::store::Snapshot;

use super::DetailState;
use crate::choices::{Choice, Choices};
use crate::date_pickers::{
    add_session_menu, due_menu, due_time_menu, estimate_menu, is_paused, reminder_label,
    reminder_menu, schedule_menu, session_menu,
};
use crate::facts::Glyph;
use crate::pickers::{
    assignee_menu, energy_menu, priority_menu, project_menu, section_menu, shown_status,
    status_menu, tag_menu, team_menu,
};
use crate::ui::Ctx;
use crate::words::{format_day_time, format_duration, format_short_date, handle_label, Clock};

/// The optional rows, in panel order, and their names.
pub const OPTIONAL_PROPERTIES: [(&str, &str); 6] = [
    ("energy", "Energy"),
    ("scheduled", "Scheduled"),
    ("reminder", "Reminder"),
    ("estimate", "Estimate"),
    ("repeat", "Repeat"),
    ("waiting", "Waiting on"),
];

/// The optional properties a task has a value for (`isPropertySet`).
pub fn set_properties(task: &Task, s: &Snapshot) -> Vec<&'static str> {
    let me = s.user_id.as_str();
    let sessions = s.sessions.iter().any(|x| x.task_id == task.id);
    let reminders = s
        .reminders
        .iter()
        .any(|r| r.task_id == task.id && r.user_id == me);
    let waiting = s.indexes.is_waiting(&task.id);
    OPTIONAL_PROPERTIES
        .iter()
        .map(|(k, _)| *k)
        .filter(|k| match *k {
            "energy" => task.energy_level.is_some(),
            "scheduled" => sessions || task.scheduled_at.is_some(),
            "reminder" => reminders,
            "estimate" => estimate_of(task).is_some() || task.time_spent_seconds > 0,
            "repeat" => task.recurrence.is_some(),
            "waiting" => waiting,
            _ => false,
        })
        .collect()
}

/// The names the quiet line offers: the optional properties not set yet.
pub fn quiet_names(task: &Task, s: &Snapshot) -> Vec<&'static str> {
    let set = set_properties(task, s);
    OPTIONAL_PROPERTIES
        .iter()
        .filter(|(k, _)| !set.contains(k))
        .map(|(_, n)| *n)
        .collect()
}

/// `namesThatFit` (`detail-properties.ts`, MOD-114): whole names, then "+n", never fewer than
/// one. `widths` are each name's width with its " · " before it; `more` the "+n" width.
pub fn names_that_fit(room: f32, widths: &[f32], more: f32) -> usize {
    let total: f32 = widths.iter().sum();
    if room <= 0. || !room.is_finite() || total <= room {
        return widths.len();
    }
    let mut used = 0.;
    for (i, w) in widths.iter().enumerate() {
        if used + w + more > room {
            return i.max(1);
        }
        used += w;
    }
    widths.len()
}

/// The menu a value opens.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum DetailMenu {
    Project,
    Section,
    Status,
    Assignee,
    Team,
    Priority,
    Due,
    DueTime,
    Energy,
    Scheduled,
    /// One work session's (its id).
    Session(String),
    AddSession,
    Estimate,
    Reminder,
    /// The tags "+": a checkbox per tag.
    Tags,
    /// The quiet line's names (a first value).
    AddEnergy,
    AddScheduled,
    AddEstimate,
    AddReminder,
    /// A subtask's Move up / Move down (its id).
    Subtask(String),
    /// My comment's Edit / Delete (its id).
    Comment(String),
    /// The title row's "Details ▾".
    PanelView,
    /// The title row's ⋯.
    More,
}

impl DetailState {
    /// The menu `which` opens on the open task (empty when there is none, or it may not edit).
    pub fn menu(&self, which: &DetailMenu, ctx: &Ctx) -> Choices {
        let Some(t) = self.task_id.as_deref().and_then(|id| ctx.task(id)) else {
            return Choices::default();
        };
        let s = &ctx.snapshot;
        let c = &ctx.clock;
        // A reminder is your own: anyone who can see the task may set one (D10-10).
        let own = matches!(which, DetailMenu::Reminder | DetailMenu::AddReminder);
        if !*ctx.can_edit && !own && !matches!(which, DetailMenu::PanelView) {
            return Choices::default();
        }
        let mine = || {
            s.reminders
                .iter()
                .filter(|r| r.task_id == t.id && r.user_id == s.user_id)
                .cloned()
                .collect::<Vec<_>>()
        };
        match which {
            DetailMenu::Project => project_menu(t, s),
            DetailMenu::Section => section_menu(t, s),
            DetailMenu::Status => status_menu(t, s),
            DetailMenu::Assignee => assignee_menu(t, s),
            DetailMenu::Team => team_menu(t, s),
            DetailMenu::Priority => priority_menu(t),
            DetailMenu::Due => due_menu(t, c),
            DetailMenu::DueTime => due_time_menu(t, c),
            DetailMenu::Energy | DetailMenu::AddEnergy => energy_menu(t),
            DetailMenu::Scheduled => {
                let mut mine: Vec<_> = s.sessions.iter().filter(|x| x.task_id == t.id).collect();
                mine.sort_by(|a, b| a.starts_at.cmp(&b.starts_at));
                crate::date_pickers::sessions_menu(t, &mine, c)
            }
            DetailMenu::AddScheduled => schedule_menu(t, c),
            DetailMenu::Session(id) => s
                .sessions
                .iter()
                .find(|x| x.id == *id)
                .map(|x| session_menu(x, c))
                .unwrap_or_default(),
            DetailMenu::AddSession => add_session_menu(t, c),
            DetailMenu::Estimate | DetailMenu::AddEstimate => estimate_menu(t, c),
            DetailMenu::Reminder => reminder_menu(t, &mine(), c),
            DetailMenu::AddReminder => reminder_menu(t, &[], c),
            DetailMenu::Tags => tag_menu(t, s),
            DetailMenu::Subtask(id) => super::subtasks::move_menu(t, id, s),
            DetailMenu::Comment(id) => super::feed::comment_menu(id),
            DetailMenu::PanelView => {
                Choices::new(vec![Choice::radio("detail-view-details", "Details", true)])
            }
            DetailMenu::More => super::header::more_menu(&t.id, *ctx.can_edit),
        }
    }
}

/// What a value leads with.
#[derive(Clone, Debug, PartialEq)]
pub enum Lead {
    Status(Glyph),
    /// The assignee's face: `Some((id, name))`, `None` a member nobody knows; no assignee: the
    /// ring (`Lead::Ring`).
    Face(Option<(String, String)>),
    Ring,
    /// Bars, 0–3.
    Priority(u8),
    Energy(u8),
    Calendar,
    /// A work session's calendar-and-clock (`SessionsValue`).
    CalendarClock,
}

/// One value in a property row.
#[derive(Clone, Debug, PartialEq)]
pub struct Value {
    /// The element id ("detail-status").
    pub id: String,
    /// Its accessible label ("Status: To do").
    pub label: String,
    /// The words shown ("To do", "Set date").
    pub shown: String,
    pub lead: Option<Lead>,
    /// The menu it opens (None: a plain value; a viewer gets none but their reminders).
    pub menu: Option<DetailMenu>,
    /// A value not set yet: drawn muted.
    pub empty: bool,
}

/// A property row: its name and its values.
#[derive(Clone, Debug, PartialEq)]
pub struct Row {
    pub name: &'static str,
    pub values: Vec<Value>,
}

/// One crumb.
#[derive(Clone, Debug, PartialEq)]
pub struct Crumb {
    pub id: &'static str,
    pub label: String,
    pub shown: String,
    /// A project's label colour (none for the Inbox).
    pub hue: Option<LabelColor>,
    /// The Inbox's tray icon, or the parent's corner arrow.
    pub inbox: bool,
    pub parent: bool,
    pub menu: Option<DetailMenu>,
}

/// A tag chip.
#[derive(Clone, Debug, PartialEq)]
pub struct TagFact {
    pub id: String,
    pub name: String,
    pub hue: LabelColor,
}

/// Everything above the description: the crumbs, the handle, the title and its state line, the
/// property rows, the tags and the quiet line.
#[derive(Clone, Debug, PartialEq)]
pub struct TopFacts {
    pub title: String,
    pub done: bool,
    /// "Done Oct 8 by you" on a done task; "Won’t do" on a won't-do one.
    pub state_line: Option<String>,
    pub crumbs: Vec<Crumb>,
    /// "PAR-1": the crumb line's end ("Copy PAR-1").
    pub handle: Option<String>,
    pub queued: bool,
    pub rows: Vec<Row>,
    /// "Tags: design, frontend" or "Tags: none".
    pub tags_label: String,
    pub tags: Vec<TagFact>,
    /// The quiet line's names ("Add property: Energy · …" its label), none when all are set.
    pub quiet: Vec<&'static str>,
    /// The Repeat row shows (the editor opens from it).
    pub repeat: Option<String>,
}

impl TopFacts {
    /// The quiet line's label.
    pub fn quiet_label(&self) -> Option<String> {
        (!self.quiet.is_empty()).then(|| format!("Add property: {}", self.quiet.join(" · ")))
    }

    /// The value with this id, in any row (tests and the drawing's lookups).
    pub fn value(&self, id: &str) -> Option<&Value> {
        self.rows
            .iter()
            .flat_map(|r| &r.values)
            .find(|v| v.id == id)
    }

    /// The crumb with this id.
    pub fn crumb(&self, id: &str) -> Option<&Crumb> {
        self.crumbs.iter().find(|c| c.id == id)
    }
}

pub fn level_word(p: Option<PriorityLevel>) -> &'static str {
    match p {
        Some(PriorityLevel::High) => "High",
        Some(PriorityLevel::Medium) => "Medium",
        Some(PriorityLevel::Low) => "Low",
        None => "none",
    }
}

pub fn energy_word(e: EnergyLevel) -> &'static str {
    match e {
        EnergyLevel::High => "High",
        EnergyLevel::Medium => "Medium",
        EnergyLevel::Low => "Low",
    }
}

fn level_bars(p: Option<PriorityLevel>) -> u8 {
    match p {
        Some(PriorityLevel::High) => 3,
        Some(PriorityLevel::Medium) => 2,
        Some(PriorityLevel::Low) => 1,
        None => 0,
    }
}

fn energy_bars(e: EnergyLevel) -> u8 {
    match e {
        EnergyLevel::High => 3,
        EnergyLevel::Medium => 2,
        EnergyLevel::Low => 1,
    }
}

/// The session the row shows: the next one not ended, else the latest (`shownSession`).
fn shown_session<'a>(
    sorted: &[&'a moduo_contracts::model::TaskSession],
    clock: &Clock,
) -> Option<&'a moduo_contracts::model::TaskSession> {
    let now = clock.now.timestamp();
    let ended = |iso: &str| {
        iso.parse::<jiff::Timestamp>()
            .map(|e| e <= now)
            .unwrap_or(true)
    };
    sorted
        .iter()
        .find(|s| !ended(&s.ends_at))
        .or(sorted.last())
        .copied()
}

/// "Oct 7, 9:00 AM · 2h" (`sessionLabel`: `formatDayTime` and the length).
fn session_words(s: &moduo_contracts::model::TaskSession, clock: &Clock) -> String {
    let day_time = format_day_time(&s.starts_at, clock);
    let minutes = match (
        s.starts_at.parse::<jiff::Timestamp>(),
        s.ends_at.parse::<jiff::Timestamp>(),
    ) {
        (Ok(a), Ok(b)) => (b.as_second() - a.as_second()).div_euclid(60),
        _ => 0,
    };
    format!("{day_time} · {}", format_duration(minutes))
}

/// Words a value shows while not set (drawn muted).
fn is_empty_word(shown: &str) -> bool {
    matches!(
        shown,
        "Add time"
            | "No date"
            | "Set date"
            | "None"
            | "Set priority"
            | "Set energy"
            | "Add reminder"
            | "Add session"
            | "Team"
            | "Unassigned"
    )
}

fn value(
    id: &str,
    label: String,
    shown: String,
    lead: Option<Lead>,
    menu: Option<DetailMenu>,
) -> Value {
    Value {
        id: id.into(),
        empty: is_empty_word(&shown),
        label,
        shown,
        lead,
        menu,
    }
}

/// The top's facts for a task.
pub fn top_facts(t: &Task, ctx: &Ctx, task_key: Option<&str>) -> TopFacts {
    let s = &ctx.snapshot;
    let clock = &ctx.clock;
    let edit = *ctx.can_edit;
    let menu = |m: DetailMenu| edit.then_some(m);
    let bucket = s
        .buckets
        .iter()
        .chain(s.archived_buckets.iter())
        .find(|b| b.id == t.bucket_id);
    let project = bucket.map_or_else(
        || "Private project".to_string(),
        |b| {
            if b.is_system {
                "Inbox".into()
            } else {
                b.name.clone()
            }
        },
    );
    let parent = t
        .parent_id
        .as_deref()
        .and_then(|p| s.tasks.iter().find(|x| x.id == p));
    let mut crumbs = vec![Crumb {
        id: "detail-project",
        label: format!("Project: {project}"),
        shown: project,
        hue: bucket
            .filter(|b| !b.is_system)
            .map(|b| bucket_dot_color(b.color.as_deref())),
        inbox: bucket.is_some_and(|b| b.is_system),
        parent: false,
        menu: menu(DetailMenu::Project),
    }];
    let has_sections = s.sections.iter().any(|x| x.project_id == t.bucket_id);
    if has_sections && parent.is_none() {
        let section = t
            .section_id
            .clone()
            .flatten()
            .and_then(|id| {
                s.sections
                    .iter()
                    .find(|x| x.id == id)
                    .map(|x| x.name.clone())
            })
            .unwrap_or_else(|| "No section".into());
        crumbs.push(Crumb {
            id: "detail-section",
            label: format!("Section: {section}"),
            shown: section,
            hue: None,
            inbox: false,
            parent: false,
            menu: menu(DetailMenu::Section),
        });
    }
    if let Some(p) = parent {
        let title = untitled(&p.title);
        crumbs.push(Crumb {
            id: "detail-parent",
            label: format!("Parent: {title}"),
            shown: title,
            hue: None,
            inbox: false,
            parent: true,
            menu: None,
        });
    }

    let (_, status_name) = shown_status(t, s);
    let assignee = match t.assignee_id.as_deref() {
        None => "Unassigned".to_string(),
        Some(a) if a == s.user_id => "You".to_string(),
        Some(_) => "A member".to_string(),
    };
    let face = match t.assignee_id.as_deref() {
        None => Lead::Ring,
        Some(uid) => Lead::Face(
            ctx.people
                .get(uid)
                .filter(|n| !n.is_empty())
                .map(|n| (uid.to_string(), n.clone())),
        ),
    };
    let mut assignee_values = vec![value(
        "detail-assignee",
        format!("Assignee: {assignee}"),
        assignee,
        Some(face),
        menu(DetailMenu::Assignee),
    )];
    if !s.teams.is_empty() {
        let team = t
            .team_id
            .clone()
            .flatten()
            .and_then(|id| s.teams.iter().find(|x| x.id == id).map(|x| x.name.clone()));
        let label = team
            .as_ref()
            .map_or("Route to a team".to_string(), |n| format!("Team: {n}"));
        assignee_values.push(value(
            "detail-team",
            label,
            team.unwrap_or_else(|| "Team".into()),
            None,
            menu(DetailMenu::Team),
        ));
    }
    // The property's date field reads the day only ("Oct 6"), as `DateField` does: the
    // row's "· late" lives in the list, not in the detail pane.
    let due = t
        .due_date
        .as_deref()
        .map(|d| format_short_date(d, clock))
        .filter(|s| !s.is_empty());
    let mut due_values = vec![value(
        "detail-due",
        format!("Due: {}", due.clone().unwrap_or_else(|| "none".into())),
        due.unwrap_or_else(|| "Set date".into()),
        Some(Lead::Calendar),
        menu(DetailMenu::Due),
    )];
    // `DueTimeValue`: none without a due date, nor read-only without a time.
    if t.due_date.is_some() && (edit || t.due_time.is_some()) {
        let time = t.due_time.clone();
        due_values.push(value(
            "detail-due-time",
            format!(
                "Due time: {}",
                time.clone().unwrap_or_else(|| "none".into())
            ),
            time.unwrap_or_else(|| "Add time".into()),
            None,
            menu(DetailMenu::DueTime),
        ));
    }
    let mut rows = vec![
        Row {
            name: "Status",
            values: vec![value(
                "detail-status",
                format!("Status: {status_name}"),
                status_name.clone(),
                Some(Lead::Status(Glyph::of(t.category()))),
                menu(DetailMenu::Status),
            )],
        },
        Row {
            name: "Assignee",
            values: assignee_values,
        },
        Row {
            name: "Priority",
            values: vec![value(
                "detail-priority",
                format!("Priority: {}", level_word(t.priority)),
                if t.priority.is_some() {
                    level_word(t.priority).into()
                } else {
                    "Set priority".into()
                },
                Some(Lead::Priority(level_bars(t.priority))),
                menu(DetailMenu::Priority),
            )],
        },
        Row {
            name: "Due",
            values: due_values,
        },
    ];
    let set = set_properties(t, s);
    if let Some(e) = t.energy_level {
        rows.push(Row {
            name: "Energy",
            values: vec![value(
                "detail-energy",
                format!("Energy: {}", energy_word(e)),
                energy_word(e).into(),
                Some(Lead::Energy(energy_bars(e))),
                menu(DetailMenu::Energy),
            )],
        });
    }
    if set.contains(&"scheduled") {
        // `SessionsValue`: one value, the session it shows ("Oct 7, 9:00 AM · 2h"), "+n" for
        // the others; "Add session" while there is none.
        let mut mine: Vec<_> = s.sessions.iter().filter(|x| x.task_id == t.id).collect();
        mine.sort_by(|a, b| a.starts_at.cmp(&b.starts_at));
        let shown = shown_session(&mine, clock);
        let mut values = vec![match shown {
            Some(ss) => {
                let words = session_words(ss, clock);
                value(
                    "detail-scheduled",
                    format!("Scheduled: {words}"),
                    words,
                    Some(Lead::CalendarClock),
                    menu(DetailMenu::Scheduled),
                )
            }
            None => value(
                "detail-scheduled",
                "Scheduled: add a session".into(),
                "Add session".into(),
                Some(Lead::CalendarClock),
                edit.then_some(DetailMenu::AddSession),
            ),
        }];
        if mine.len() > 1 {
            let mut more = value(
                "detail-scheduled-more",
                format!("{} more sessions", mine.len() - 1),
                format!("+{}", mine.len() - 1),
                None,
                None,
            );
            more.empty = true;
            values.push(more);
        }
        rows.push(Row {
            name: "Scheduled",
            values,
        });
    }
    if set.contains(&"estimate") {
        let shown = estimate_of(t)
            .map(|m| format!("~{}", format_duration(m)))
            .unwrap_or_else(|| "Tracked".into());
        rows.push(Row {
            name: "Estimate",
            values: vec![value(
                "detail-estimate",
                format!("Estimate: {shown}"),
                shown,
                None,
                menu(DetailMenu::Estimate),
            )],
        });
    }
    if set.contains(&"reminder") {
        let first = s
            .reminders
            .iter()
            .find(|r| r.task_id == t.id && r.user_id == s.user_id)
            .map(|r| {
                format!(
                    "{}{}",
                    reminder_label(r, clock),
                    if is_paused(r) { " · paused" } else { "" }
                )
            });
        rows.push(Row {
            name: "Reminder",
            values: vec![value(
                "detail-reminder",
                format!(
                    "Reminder: {}",
                    first.clone().unwrap_or_else(|| "add one".into())
                ),
                first.unwrap_or_else(|| "Add reminder".into()),
                None,
                Some(DetailMenu::Reminder),
            )],
        });
    }
    let repeat = set.contains(&"repeat").then(|| {
        t.recurrence
            .as_ref()
            .and_then(moduo_tasks_core::repeat::recurrence::RecurrenceRule::from_value)
            .map_or_else(|| "Set".into(), |r| r.rrule.clone())
    });
    let mut tags: Vec<TagFact> = s
        .tag_links
        .iter()
        .filter(|l| l.entity_type == "task" && l.entity_id == t.id)
        .filter_map(|l| s.tags.iter().find(|tg| tg.id == l.tag_id))
        .map(|tg| TagFact {
            id: tg.id.clone(),
            name: tg.name.clone(),
            hue: bucket_dot_color(tg.color.as_deref()),
        })
        .collect();
    // The label keeps the links' order; the chips sort by name.
    let tags_label = if tags.is_empty() {
        "Tags: none".to_string()
    } else {
        let names: Vec<_> = tags.iter().map(|tg| tg.name.as_str()).collect();
        format!("Tags: {}", names.join(", "))
    };
    tags.sort_by_key(|tg| tg.name.to_lowercase());
    let category = t.category();
    let state_line = match category {
        TaskStatusCategory::Done => {
            let mut label = String::from("Done");
            if let Some(at) = t.completed_at.as_deref() {
                label.push_str(&format!(" {}", format_short_date(at, clock)));
            }
            if let Some(b) = t.completed_by.as_deref() {
                label.push_str(if b == s.user_id {
                    " by you"
                } else {
                    " by a member"
                });
            }
            Some(label)
        }
        TaskStatusCategory::WontDo => Some("Won’t do".into()),
        _ => None,
    };
    TopFacts {
        title: untitled(&t.title),
        done: category == TaskStatusCategory::Done,
        state_line,
        crumbs,
        handle: handle_label(task_key, t.number),
        queued: s
            .queue
            .iter()
            .any(|q| q.task_id == t.id && q.user_id == s.user_id),
        rows,
        tags_label,
        tags,
        quiet: quiet_names(t, s),
        repeat,
    }
}

/// A title, or "Untitled".
pub fn untitled(title: &str) -> String {
    if title.trim().is_empty() {
        "Untitled".into()
    } else {
        title.to_string()
    }
}

/// The menu a quiet name opens, if any (Repeat and Waiting on open none here).
pub fn quiet_menu(name: &str) -> Option<DetailMenu> {
    match name {
        "Energy" => Some(DetailMenu::AddEnergy),
        "Scheduled" => Some(DetailMenu::AddScheduled),
        "Estimate" => Some(DetailMenu::AddEstimate),
        "Reminder" => Some(DetailMenu::AddReminder),
        _ => None,
    }
}

/// The quiet name's element id ("add-reminder").
pub fn quiet_id(name: &str) -> String {
    format!("add-{}", name.to_lowercase().replace(' ', "-"))
}

impl DetailState {
    /// The top's facts for the open task.
    pub fn top(&self, ctx: &Ctx) -> Option<TopFacts> {
        let t = self.task_id.as_deref().and_then(|id| ctx.task(id))?;
        Some(top_facts(t, ctx, self.task_key.as_deref()))
    }
}
