//! The plan's words and people (`plan.ts`, second half): what was left out and changed, as
//! sentences; due dates kept as text; tags; and the people a file names, matched only from what the
//! member list already shows the person importing.

use std::collections::HashMap;
use std::sync::LazyLock;

use regex::Regex;

use super::count_words;
use super::plan::{
    bump, clip, clip_description, clip_name, plan_tasks, ImportPlan, NoteKind, Notes, PlanComment,
    PlanPerson, PlanTask, SkipReason, Skipped, IMPORT_MAX_COMMENTS, IMPORT_MAX_TASKS,
};
use super::sources::source_label;

fn skip_words(k: SkipReason, n: usize) -> String {
    match k {
        SkipReason::Archived => format!("{n} archived in the source"),
        SkipReason::Untitled => format!("{n} without a title"),
        SkipReason::Finished => format!("{n} finished"),
        SkipReason::OverLimit => {
            format!("{n} over the {}-task limit", count_words(IMPORT_MAX_TASKS))
        }
        SkipReason::ParentLeftOut => format!("{n} whose parent was left out"),
    }
}

/// "12 archived in the source · 3 finished", in a fixed order.
pub fn describe_skips(skipped: &Skipped) -> Vec<String> {
    skipped
        .iter()
        .filter(|(_, &n)| n > 0)
        .map(|(&k, &n)| skip_words(k, n))
        .collect()
}

pub fn skipped_total(skipped: &Skipped) -> usize {
    skipped.values().sum()
}

fn note_words(k: NoteKind, n: usize) -> String {
    let one = n == 1;
    let pick = |a: &'static str, b: &'static str| if one { a } else { b };
    match k {
        NoteKind::RepeatAsText => format!(
            "{n} {} Moduo can't follow, kept as text in the description",
            pick("repeat", "repeats")
        ),
        NoteKind::DateAsText => format!(
            "{n} {} we couldn't read, kept as text in the description",
            pick("date", "dates")
        ),
        NoteKind::StartDropped => format!(
            "{n} start {} left out (tasks have a due date only)",
            pick("date", "dates")
        ),
        NoteKind::Flattened => format!(
            "{n} deeper {} moved up to one level",
            pick("subtask", "subtasks")
        ),
        NoteKind::EstimateDropped => {
            format!("{n} {} in points left out", pick("estimate", "estimates"))
        }
        NoteKind::CommentsDropped => format!(
            "{n} older {} left out ({IMPORT_MAX_COMMENTS} kept per task)",
            pick("comment", "comments")
        ),
        NoteKind::AttachmentsDropped => format!(
            "{n} {} in the source",
            pick("attachment stays", "attachments stay")
        ),
        NoteKind::EpicAsSection => format!(
            "{n} {} (an epic's own description and comments stay in Jira)",
            pick("epic became a section", "epics became sections")
        ),
    }
}

/// The plan's notes as sentences, in a fixed order.
pub fn describe_notes(notes: &Notes) -> Vec<String> {
    notes
        .iter()
        .filter(|(_, &n)| n > 0)
        .map(|(&k, &n)| note_words(k, n))
        .collect()
}

/// A due date as the file wrote it: the date when it reads, else the words kept at the end of the
/// description ("Due in Jira: 24.10.2026") and counted, never dropped silently.
pub fn due_or_text(
    plan: &mut ImportPlan,
    raw: &str,
    read: impl Fn(&str) -> Option<String>,
    description: String,
) -> (Option<String>, String) {
    let v = raw.trim();
    if v.is_empty() {
        return (None, description);
    }
    if let Some(day) = read(v) {
        return (Some(day), description);
    }
    bump(&mut plan.notes, NoteKind::DateAsText, 1);
    let line = format!("Due in {}: {v}", source_label(plan.source));
    let text = if description.is_empty() {
        line
    } else {
        format!("{description}\n\n{line}")
    };
    (None, clip_description(&text))
}

/// Keep the last IMPORT_MAX_COMMENTS comments of a task; count the rest.
pub fn keep_comments(notes: &mut Notes, mut comments: Vec<PlanComment>) -> Vec<PlanComment> {
    if comments.len() <= IMPORT_MAX_COMMENTS {
        return comments;
    }
    let over = comments.len() - IMPORT_MAX_COMMENTS;
    bump(notes, NoteKind::CommentsDropped, over);
    comments.split_off(over)
}

/// Tag names: trimmed, without "#" or "@", once each (any case); at most 20.
pub fn clean_tags<S: AsRef<str>>(names: &[S]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for raw in names {
        let bare = raw.as_ref().trim_start_matches(['#', '@']);
        // A tag's name is at most 50 characters (tasks_op_tag).
        let n = clip(&bare.split_whitespace().collect::<Vec<_>>().join(" "), 50);
        if n.is_empty() || out.iter().any(|o| o.to_lowercase() == n.to_lowercase()) {
            continue;
        }
        out.push(n);
    }
    out.truncate(20);
    out
}

static EMAIL: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#"(?i)[^\s<>(),;"]+@[^\s<>(),;"]+\.[a-z]{2,}"#).unwrap());
static ANGLED: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"<[^>]*>").unwrap());

/// An email, when the value looks like one (lower case).
pub fn email_in(value: &str) -> Option<String> {
    EMAIL.find(value).map(|m| m.as_str().to_lowercase())
}

/// A person from an export's cells: a name, an email, or both ("Ana <ana@x.io>").
pub fn person_from(name: &str, email: &str) -> Option<PlanPerson> {
    let mail = email_in(email).or_else(|| email_in(name));
    let mut words = ANGLED.replace_all(name, " ").into_owned();
    if let Some(m) = &mail {
        let re = Regex::new(&format!("(?i){}", regex::escape(m))).expect("an escaped email");
        words = re.replace(&words, " ").into_owned();
    }
    let n = clip_name(&words);
    let n = (!n.is_empty()).then_some(n);
    (n.is_some() || mail.is_some()).then_some(PlanPerson {
        name: n,
        email: mail,
    })
}

/// One key per person in a file: their email, else their name (any case).
pub fn person_key(p: &PlanPerson) -> String {
    p.email
        .as_deref()
        .or(p.name.as_deref())
        .unwrap_or("")
        .to_lowercase()
}

/// How the preview names them: "Maya Chen · maya@example.com".
pub fn person_label(p: &PlanPerson) -> String {
    let parts: Vec<&str> = [p.name.as_deref(), p.email.as_deref()]
        .into_iter()
        .flatten()
        .collect();
    if parts.is_empty() {
        "Someone".into()
    } else {
        parts.join(" · ")
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FilePerson {
    pub key: String,
    pub label: String,
    pub person: PlanPerson,
    pub tasks: usize,
}

/// The people a plan's tasks name, with how many tasks each, most first; with `only`, just the
/// tasks it keeps (a re-run's new tasks: earlier ones keep who's on them).
pub fn plan_people(plan: &ImportPlan, only: Option<&dyn Fn(&PlanTask) -> bool>) -> Vec<FilePerson> {
    let mut out: Vec<FilePerson> = Vec::new();
    for t in plan_tasks(plan) {
        let Some(a) = &t.assignee else { continue };
        if only.is_some_and(|f| !f(t)) {
            continue;
        }
        let key = person_key(a);
        match out.iter_mut().find(|p| p.key == key) {
            Some(seen) => seen.tasks += 1,
            None => out.push(FilePerson {
                key,
                label: person_label(a),
                person: a.clone(),
                tasks: 1,
            }),
        }
    }
    out.sort_by(|a, b| {
        b.tasks
            .cmp(&a.tasks)
            .then_with(|| a.label.to_lowercase().cmp(&b.label.to_lowercase()))
    });
    out
}

/// A workspace member as the assignee pickers show them (names; no emails).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Member {
    pub user_id: String,
    pub full_name: String,
    pub can_take_tasks: bool,
}

/// The person importing.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Me {
    pub user_id: String,
    pub email: Option<String>,
}

/// Who each person in the file is here, as far as the app already shows the person importing:
/// themselves by their own email, a member by their name when exactly one member who can take
/// tasks has it. Everyone else is picked by hand (default Unassigned).
pub fn suggest_assignees(
    people: &[(String, PlanPerson)],
    members: &[Member],
    me: &Me,
) -> HashMap<String, Option<String>> {
    let mut by_name: HashMap<String, Vec<&str>> = HashMap::new();
    for m in members {
        let k = m.full_name.trim().to_lowercase();
        if m.can_take_tasks && !k.is_empty() {
            by_name.entry(k).or_default().push(&m.user_id);
        }
    }
    let mine = me
        .email
        .as_deref()
        .map(|e| e.trim().to_lowercase())
        .filter(|e| !e.is_empty());
    let mut out = HashMap::new();
    for (key, person) in people {
        if mine.is_some() && person.email == mine {
            out.insert(key.clone(), Some(me.user_id.clone()));
            continue;
        }
        let named = person
            .name
            .as_ref()
            .and_then(|n| by_name.get(&n.trim().to_lowercase()));
        out.insert(
            key.clone(),
            named.filter(|v| v.len() == 1).map(|v| v[0].to_string()),
        );
    }
    out
}
