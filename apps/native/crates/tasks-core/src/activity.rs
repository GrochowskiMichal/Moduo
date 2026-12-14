//! The activity trail's sentences (`activity.ts`): one quiet, factual sentence per intent op, newest
//! last in the feed. The trap: an op a newer client added falls back to its own name, so the trail
//! never lies by omission.

use jiff::civil::Date;
use jiff::tz::TimeZone;
use jiff::Timestamp;
use serde_json::Value;

/// Who did it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ActorType {
    User,
    Agent,
    ApiKey,
    System,
    /// A D.I. acting through a key bound to it (ANW-3).
    Di,
}

impl ActorType {
    pub fn parse(s: &str) -> Self {
        match s {
            "agent" => ActorType::Agent,
            "api_key" => ActorType::ApiKey,
            "system" => ActorType::System,
            "di" => ActorType::Di,
            _ => ActorType::User,
        }
    }
}

/// "You", the recorded name, or a quiet fallback (`activityActorName`). A D.I.'s change reads as
/// its name ("D.I. Mike"), never "You": its id is the D.I.'s (`isDiActor`, `diActorName`).
pub fn activity_actor_name(
    kind: ActorType,
    actor_id: Option<&str>,
    label: Option<&str>,
    me: Option<&str>,
) -> String {
    if kind == ActorType::Di {
        return di_actor_name(label);
    }
    if actor_id.is_some() && actor_id == me {
        return "You".into();
    }
    if let Some(l) = label.filter(|l| !l.is_empty()) {
        return l.into();
    }
    match kind {
        ActorType::Agent => "Moduo".into(),
        ActorType::ApiKey => "An API client".into(),
        _ => "Someone".into(),
    }
}

/// A D.I.'s display name: the server's label ("D.I. Mike", "D.I. Mike G."), else "A D.I."
/// (`diActorName`).
pub fn di_actor_name(label: Option<&str>) -> String {
    label
        .filter(|l| !l.is_empty())
        .map_or_else(|| "A D.I.".into(), str::to_string)
}

fn s<'a>(v: &'a Value, k: &str) -> Option<&'a str> {
    v.get(k).and_then(|x| x.as_str()).filter(|x| !x.is_empty())
}

fn date_word(iso: &str, tz: &TimeZone) -> Option<String> {
    let t = iso.parse::<Timestamp>().ok()?;
    Some(
        t.to_zoned_datetime(tz.clone())
            .strftime("%b %-d")
            .to_string(),
    )
}

fn when_word(iso: Option<&str>, tz: &TimeZone) -> Option<String> {
    let t = iso?.parse::<Timestamp>().ok()?;
    Some(
        t.to_zoned_datetime(tz.clone())
            .strftime("%b %-d, %-I:%M %p")
            .to_string(),
    )
}

fn queue_day(v: Option<&str>) -> Option<String> {
    let d: Date = v?.parse().ok()?;
    Some(d.strftime("%b %-d").to_string())
}

fn field_name(f: &str) -> String {
    match f {
        "title" => "the title",
        "description" => "the description",
        "bucket_id" => "the project",
        "parent_id" => "the parent task",
        "due_date" => "the due date",
        "scheduled_at" => "the scheduled time",
        "duration_minutes" | "estimate_minutes" => "the estimate",
        "recurrence" => "the repeat",
        "energy_level" => "the energy",
        "priority" => "the priority",
        "section_id" => "the section",
        "team_id" => "the team",
        other => other,
    }
    .to_string()
}

fn update_line(p: &Value, tz: &TimeZone) -> String {
    let fields: Vec<&str> = p
        .get("fields")
        .and_then(|f| f.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str()).collect())
        .unwrap_or_default();
    if fields.len() == 1 {
        let field = fields[0];
        let to = p
            .get(field)
            .and_then(|c| c.get("to"))
            .filter(|v| !v.is_null());
        let to_s = to.and_then(|v| v.as_str()).filter(|x| !x.is_empty());
        let line = match field {
            "title" => Some(to_s.map_or("cleared the title".into(), |t| {
                format!("renamed this to “{t}”")
            })),
            "description" => Some("edited the description".into()),
            "due_date" => Some(
                to_s.and_then(|t| date_word(t, tz))
                    .map_or("cleared the due date".into(), |d| {
                        format!("set the due date to {d}")
                    }),
            ),
            "scheduled_at" => Some(
                when_word(to_s, tz).map_or("cleared the scheduled time".into(), |w| {
                    format!("scheduled this for {w}")
                }),
            ),
            "bucket_id" => {
                let n = p
                    .get("subtasks_moved")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(0);
                Some(if s(p, "reason") == Some("project_deleted") {
                    if n > 0 {
                        "deleted this task's project · it moved to an Inbox with its subtasks"
                            .into()
                    } else {
                        "deleted this task's project · it moved to an Inbox".into()
                    }
                } else if n == 1 {
                    "moved this and its subtask to another project".into()
                } else if n > 1 {
                    format!("moved this and its {n} subtasks to another project")
                } else {
                    "moved this to another project".into()
                })
            }
            "parent_id" => Some(
                if to.is_some() {
                    "made this a subtask"
                } else {
                    "made this a top-level task"
                }
                .into(),
            ),
            "priority" => Some(match to_s {
                Some("high") => "set high priority".into(),
                Some("medium") => "set medium priority".into(),
                Some("low") => "set low priority".into(),
                _ => "cleared the priority".into(),
            }),
            "recurrence" => Some(
                if to.is_some() {
                    "changed how this repeats"
                } else {
                    "stopped this repeating"
                }
                .into(),
            ),
            "section_id" => Some(
                if to.is_some() {
                    "moved this to a section"
                } else {
                    "moved this to No section"
                }
                .into(),
            ),
            "team_id" => Some(
                if to.is_some() {
                    "routed this to a team"
                } else {
                    "took this off its team"
                }
                .into(),
            ),
            _ => None,
        };
        if let Some(l) = line {
            return l;
        }
    }
    let names: Vec<String> = fields.iter().map(|f| field_name(f)).collect();
    match names.len() {
        0 => "edited this".into(),
        1 => format!("changed {}", names[0]),
        n => format!("changed {} and {}", names[..n - 1].join(", "), names[n - 1]),
    }
}

fn waiting_line(verb: &str, p: &Value) -> String {
    match s(p, "kind") {
        Some("text") => {
            s(p, "label").map_or(format!("{verb} something"), |l| format!("{verb} “{l}”"))
        }
        Some("email") => format!("{verb} an email"),
        Some("agent") => format!("{verb} an agent"),
        Some("person") => format!("{verb} someone"),
        _ => format!("{verb} something"),
    }
}

/// Ops that are notifications rather than trail entries.
pub fn is_trail_entry(op: &str) -> bool {
    !matches!(
        op,
        "tasks.completed"
            | "tasks.reminder"
            | "tasks.routed"
            | "tasks.team_check_back"
            | "tasks.handed_back"
            | "tasks.agent_status"
    )
}

fn tag_line(p: &Value) -> String {
    let names = |k: &str| -> Vec<String> {
        p.get(k)
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|x| x.as_str())
                    .filter(|x| !x.is_empty())
                    .map(|x| format!("“{x}”"))
                    .collect()
            })
            .unwrap_or_default()
    };
    let (added, removed) = (names("added"), names("removed"));
    let mut parts = Vec::new();
    if !added.is_empty() {
        parts.push(format!("tagged this {}", added.join(", ")));
    }
    if !removed.is_empty() {
        parts.push(format!("untagged {}", removed.join(", ")));
    }
    if parts.is_empty() {
        "changed the tags".into()
    } else {
        parts.join(" and ")
    }
}

fn status_line(p: &Value) -> String {
    let from = s(p, "from");
    let to = s(p, "to");
    fn legacy(x: Option<&str>) -> Option<&str> {
        x.map(|v| if v == "archived" { "wont_do" } else { v })
    }
    let to_cat = s(p, "to_category").or(legacy(to));
    let from_cat = s(p, "from_category").or(legacy(from));
    let to_name = s(p, "to_name");
    if to_cat == Some("done") {
        return "completed this".into();
    }
    if to_cat == Some("wont_do") {
        return "marked this Won’t do".into();
    }
    if s(p, "reason") == Some("scheduled") {
        return format!(
            "scheduled this, so it moved to {}",
            to_name.unwrap_or("To do")
        );
    }
    if matches!(from_cat, Some("done") | Some("wont_do")) && to_cat == Some("todo") {
        return "reopened this".into();
    }
    if to_cat == Some("in_progress") && to_name.is_none_or(|n| n == "In progress") {
        return "started this".into();
    }
    if let Some(n) = to_name {
        return format!("set this to {n}");
    }
    match to {
        Some("todo") => "set this to To do".into(),
        Some("in_progress") => "set this to In progress".into(),
        Some(t) => format!("set this to {t}"),
        None => "changed the status".into(),
    }
}

/// The action sentence, after the actor's name (`activityLine`).
pub fn activity_line(op: &str, p: &Value, tz: &TimeZone) -> String {
    match op {
        "tasks.create" => "created this".into(),
        "tasks.update" => update_line(p, tz),
        "tasks.delete" => "deleted this".into(),
        "tasks.restore" => "restored this".into(),
        "tasks.commit" => {
            if p.get("reordered").and_then(|v| v.as_bool()) == Some(true) {
                "sent this to the end of the queue".into()
            } else {
                queue_day(s(p, "for")).map_or("committed this".into(), |d| {
                    format!("committed this for {d}")
                })
            }
        }
        "tasks.uncommit" | "tasks.queue_remove" => "removed this from the queue".into(),
        "tasks.skip_today" => "skipped this for the day".into(),
        "tasks.queue_add" => if s(p, "at") == Some("top") {
            "queued this first"
        } else {
            "queued this"
        }
        .into(),
        "tasks.set_status" => status_line(p),
        "tasks.reschedule" => when_word(s(p, "to"), tz).map_or("rescheduled this".into(), |w| {
            format!("rescheduled this to {w}")
        }),
        "tasks.unschedule" => "cleared the scheduled time".into(),
        "tasks.session_add" => when_word(s(p, "starts_at"), tz)
            .map_or("scheduled a session".into(), |w| {
                format!("scheduled a session for {w}")
            }),
        "tasks.session_move" => when_word(s(p, "to"), tz).map_or("moved a session".into(), |w| {
            format!("moved a session to {w}")
        }),
        "tasks.session_remove" => "removed a session".into(),
        "tasks.tag" => tag_line(p),
        "tasks.waiting_add" => waiting_line("is waiting on", p),
        "tasks.waiting_remove" => waiting_line("stopped waiting on", p),
        "tasks.skip_occurrence" => when_word(s(p, "to"), tz)
            .map_or("skipped an occurrence".into(), |w| {
                format!("skipped an occurrence — next {w}")
            }),
        "tasks.catch_up" => {
            let to = when_word(s(p, "to"), tz);
            let reset = p
                .get("subtasks_reset")
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            let tail = if reset > 0 {
                format!(
                    " · {reset} {} to do again",
                    if reset == 1 { "subtask" } else { "subtasks" }
                )
            } else {
                String::new()
            };
            match s(p, "kind") {
                Some("reopen") => format!(
                    "{} (recurrence){tail}",
                    to.map_or("reopened this".into(), |t| format!("reopened this for {t}"))
                ),
                Some("adopt") => to.map_or("dated its occurrence (recurrence)".into(), |t| {
                    format!("dated its occurrence, {t} (recurrence)")
                }),
                _ => to.map_or("caught this up (recurrence)".into(), |t| {
                    format!("caught this up to {t} (recurrence)")
                }),
            }
        }
        "tasks.move_occurrence" => "moved just this occurrence".into(),
        "tasks.mentioned" => "mentioned someone in the description".into(),
        "tasks.waiting_resolved" => if s(p, "reason") == Some("email") {
            "got the reply this was waiting on"
        } else {
            "answered · no longer waited on"
        }
        .into(),
        "tasks.assigned" => {
            if p.get("to").is_some_and(|v| v.is_null()) {
                "unassigned this".into()
            } else if p.get("self").and_then(|v| v.as_bool()) == Some(true) {
                "took this".into()
            } else {
                "assigned this".into()
            }
        }
        "tasks.completed" => "completed this".into(),
        "tasks.unblocked" => s(p, "blocker_title").map_or("unblocked this".into(), |b| {
            format!("finished “{b}”, unblocking this")
        }),
        other => other.into(),
    }
}
