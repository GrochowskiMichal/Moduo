//! The /tasks URL search params, deep links and live search (`search.ts`, DF-1, U2-4, NT-30): what the
//! address bar may hold, what a `?id=` names, whether a task matches the search box (title,
//! description words, imported key, and its own handle `MOD-142`), and `#tag` / `@name` words that
//! become filter values.

use std::sync::Arc;

mod words;

use moduo_contracts::model::Task;
use serde_json::Value;

use crate::capture_parser::find_sigil_words;
use crate::filters::{filter_tasks, FilterCondition, TaskFilterContext, TaskFilterDimension};

pub use words::{description_text, description_words, is_html_description};

/// The URL's Tasks params, validated (`TasksSearch`).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TasksSearch {
    /// A task id or handle.
    pub id: Option<String>,
    /// A saved view's id (TV-U8).
    pub view: Option<String>,
    /// The place open in the centre: a sidebar scope, a project id or `view:<id>`.
    pub place: Option<String>,
}

impl TasksSearch {
    /// The params present, in the address bar's order: the task last (MOD-28).
    pub fn keys(&self) -> Vec<&'static str> {
        let mut out = vec![];
        if self.place.is_some() {
            out.push("place");
        }
        if self.view.is_some() {
            out.push("view");
        }
        if self.id.is_some() {
            out.push("id");
        }
        out
    }
}

/// The sidebar scopes a place may name besides a project or a saved view.
pub const TASKS_SCOPES: [&str; 10] = [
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

fn is_uuid(s: &str) -> bool {
    s.len() == 36
        && s.bytes().enumerate().all(|(i, b)| match i {
            8 | 13 | 18 | 23 => b == b'-',
            _ => b.is_ascii_hexdigit(),
        })
}

fn strip_prefix_ci<'a>(s: &'a str, prefix: &str) -> Option<&'a str> {
    let head = s.get(..prefix.len())?;
    head.eq_ignore_ascii_case(prefix)
        .then(|| &s[prefix.len()..])
}

/// A place the URL may hold (`isTasksPlace`); anything else is dropped, never looked up.
pub fn is_tasks_place(value: &str) -> bool {
    TASKS_SCOPES.contains(&value)
        || is_uuid(value)
        || strip_prefix_ci(value, "tmp-").is_some_and(is_uuid)
        || strip_prefix_ci(value, "view:").is_some_and(is_uuid)
}

/// The URL's params validated (`validateTasksSearch`): a non-empty id, a view id, a known place.
pub fn validate_tasks_search(search: &Value) -> TasksSearch {
    let get = |k: &str| search.get(k).and_then(Value::as_str);
    TasksSearch {
        id: get("id").filter(|s| !s.is_empty()).map(Into::into),
        view: get("view").filter(|s| is_uuid(s)).map(Into::into),
        place: get("place").filter(|s| is_tasks_place(s)).map(Into::into),
    }
}

/// What an inbound `?id=` names (`TasksDeepLinkTarget`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TasksDeepLinkTarget {
    Task { task_id: String, scope: String },
    Bucket { scope: String },
    None,
}

/// An inbound id resolved (`resolveTasksDeepLink`): a task (scoped to its bucket, "inbox" for the
/// reader's Inbox, All for a project they can't see), a bucket, or none.
pub fn resolve_tasks_deep_link(
    id: &str,
    tasks: &[Arc<Task>],
    bucket_ids: &[String],
    inbox_id: Option<&str>,
) -> TasksDeepLinkTarget {
    let known = |b: &str| bucket_ids.iter().any(|x| x == b);
    let scope_for = |b: &str| -> String {
        if Some(b) == inbox_id {
            "inbox".into()
        } else if known(b) {
            b.into()
        } else {
            "all".into()
        }
    };
    if let Some(t) = tasks.iter().find(|t| t.id == id) {
        return TasksDeepLinkTarget::Task {
            task_id: t.id.clone(),
            scope: scope_for(&t.bucket_id),
        };
    }
    if Some(id) == inbox_id || known(id) {
        return TasksDeepLinkTarget::Bucket {
            scope: scope_for(id),
        };
    }
    TasksDeepLinkTarget::None
}

/// "MOD-142", or None while the task (or the workspace) has no number / key (`taskHandle`).
pub fn task_handle(task_key: Option<&str>, number: Option<i64>) -> Option<String> {
    let key = task_key.filter(|k| !k.is_empty())?;
    Some(format!("{key}-{}", number?))
}

/// What a link to a task names in `?id=` (`taskLinkId`): its handle, else its id.
pub fn task_link_id(task_key: Option<&str>, task: &Task) -> String {
    task_handle(task_key, task.number).unwrap_or_else(|| task.id.clone())
}

/// A typed handle split into key and number: 2–5 letters, a hyphen or spaces, 1–9 digits.
fn parse_handle(handle: &str) -> Option<(&str, i64)> {
    let (key, digits) = split_handle(handle)?;
    Some((key, digits.parse().ok()?))
}

/// A typed handle as the server stores it, "KEY-N" in capitals ("mod 142" is "MOD-142"); None
/// when it isn't one.
pub fn normalize_handle(handle: &str) -> Option<String> {
    let (key, digits) = split_handle(handle)?;
    Some(format!("{}-{digits}", key.to_ascii_uppercase()))
}

fn split_handle(handle: &str) -> Option<(&str, &str)> {
    let h = handle.trim();
    let letters = h.bytes().take_while(u8::is_ascii_alphabetic).count();
    if !(2..=5).contains(&letters) {
        return None;
    }
    let (key, rest) = h.split_at(letters);
    let digits = if let Some(r) = rest.strip_prefix('-') {
        r
    } else {
        let t = rest.trim_start();
        if t.len() == rest.len() {
            return None;
        }
        t
    };
    if digits.is_empty() || digits.len() > 9 || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    Some((key, digits))
}

/// The loaded task a handle names under the workspace's current key (`taskIdForHandle`); a space
/// reads as the hyphen ("mod 99", MOD-144).
pub fn task_id_for_handle(
    handle: &str,
    tasks: &[Arc<Task>],
    task_key: Option<&str>,
) -> Option<String> {
    let (key, number) = parse_handle(handle)?;
    if !key.eq_ignore_ascii_case(task_key?) {
        return None;
    }
    tasks
        .iter()
        .find(|t| t.number == Some(number))
        .map(|t| t.id.clone())
}

/// What a handle link does next (`HandleLinkStep`, MOD-28).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HandleLinkStep {
    Task {
        task_id: String,
    },
    /// Done, Won't do and Backlog tasks are still loading.
    Wait,
    /// Ask the server (an old key, a task not loaded).
    Lookup,
}

pub fn handle_link_step(
    handle: &str,
    tasks: &[Arc<Task>],
    task_key: Option<&str>,
    rest_loaded: bool,
) -> HandleLinkStep {
    match task_id_for_handle(handle, tasks, task_key) {
        Some(task_id) => HandleLinkStep::Task { task_id },
        None if rest_loaded => HandleLinkStep::Lookup,
        None => HandleLinkStep::Wait,
    }
}

/// The server's answer for a handle (`lookupHandleLink`): "failed" (offline) is never "gone".
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HandleLookup {
    Task { task_id: String },
    Gone,
    Failed,
}

pub fn lookup_handle_link<E>(
    handle: &str,
    lookup: impl FnOnce(&str) -> Result<Option<String>, E>,
) -> HandleLookup {
    match lookup(handle) {
        Ok(Some(task_id)) => HandleLookup::Task { task_id },
        Ok(None) => HandleLookup::Gone,
        Err(_) => HandleLookup::Failed,
    }
}

/// Whether a task matches the search box (`taskMatchesQuery`): every word of the query appears in its
/// title, its description's words or its imported key, ignoring case. Its own handle under
/// `task_key` counts only whole ("MOD-99", or "mod 99" as two words). An empty query matches all.
pub fn task_matches_query(task: &Task, query: &str, task_key: Option<&str>) -> bool {
    let lower = query.to_lowercase();
    let mut words: Vec<&str> = lower.split_whitespace().collect();
    if words.is_empty() {
        return true;
    }
    if let (Some(handle), Some(key)) = (task_handle(task_key, task.number), task_key) {
        let handle = handle.to_lowercase();
        let key_word = key.to_lowercase();
        let number_word = task.number.map(|n| n.to_string()).unwrap_or_default();
        let mut rest = vec![];
        let mut i = 0;
        while i < words.len() {
            if words[i] == handle {
                i += 1;
                continue;
            }
            if words[i] == key_word && words.get(i + 1) == Some(&number_word.as_str()) {
                i += 2;
                continue;
            }
            rest.push(words[i]);
            i += 1;
        }
        words = rest;
    }
    let key = task
        .imported_from
        .as_ref()
        .and_then(|f| f.as_ref())
        .map(|f| f.key.to_lowercase())
        .unwrap_or_default();
    let haystack = format!(
        "{}\n{}\n{}",
        task.title.to_lowercase(),
        description_text(&task.description),
        key
    );
    words.iter().all(|w| haystack.contains(w))
}

/// The list a view shows: the tasks passing every filter condition and the search query.
pub fn visible_tasks(
    tasks: &[Arc<Task>],
    conditions: &[FilterCondition],
    query: &str,
    task_key: Option<&str>,
    ctx: &TaskFilterContext,
) -> Vec<Arc<Task>> {
    filter_tasks(tasks, conditions, ctx)
        .into_iter()
        .filter(|t| task_matches_query(t, query, task_key))
        .collect()
}

/// What a `#tag` or `@name` in the search box became (Tag or Assignee).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SearchToken {
    pub dimension: TaskFilterDimension,
    pub value: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SearchTag {
    pub id: String,
    pub name: String,
}

/// A member in picker order; you are found by `@me`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SearchPerson {
    pub user_id: String,
    pub name: String,
    pub is_me: bool,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SearchTokenContext {
    pub tags: Vec<SearchTag>,
    pub people: Vec<SearchPerson>,
}

/// The query left and the filter values taken from it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TakenSearch {
    pub query: String,
    pub tokens: Vec<SearchToken>,
}

/// One item by exact name (ignoring case), else a single prefix match.
fn resolve_name<'a, T>(
    word: &str,
    items: &'a [T],
    names_of: impl Fn(&T) -> Vec<String>,
) -> Option<&'a T> {
    let w = word.to_lowercase();
    let exact: Vec<&T> = items
        .iter()
        .filter(|i| names_of(i).iter().any(|n| n.to_lowercase() == w))
        .collect();
    match exact.len() {
        1 => return exact.first().copied(),
        0 => {}
        _ => return None,
    }
    let prefixed: Vec<&T> = items
        .iter()
        .filter(|i| names_of(i).iter().any(|n| n.to_lowercase().starts_with(&w)))
        .collect();
    (prefixed.len() == 1).then(|| prefixed[0])
}

/// Turns finished `#tag` and `@name` words into filter values (`takeSearchTokens`, U2-4). A word is
/// finished once a space follows it, or on Enter (`final_word`). A word matching nothing or several
/// stays in the query as text. Apply each token with [`crate::filters::add_filter_value`].
pub fn take_search_tokens(query: &str, ctx: &SearchTokenContext, final_word: bool) -> TakenSearch {
    let mut tokens = vec![];
    let mut rest = String::new();
    let mut last = 0;
    for w in find_sigil_words(query, &['#', '@'], final_word) {
        let token = if w.sigil == '#' {
            resolve_name(&w.word, &ctx.tags, |t| vec![t.name.clone()]).map(|t| SearchToken {
                dimension: TaskFilterDimension::Tag,
                value: t.id.clone(),
            })
        } else {
            resolve_name(&w.word, &ctx.people, |p| {
                if p.is_me {
                    vec!["me".into()]
                } else {
                    let first = p.name.split_whitespace().next().unwrap_or(&p.name);
                    vec![p.name.clone(), first.to_string()]
                }
            })
            .map(|p| SearchToken {
                dimension: TaskFilterDimension::Assignee,
                value: p.user_id.clone(),
            })
        };
        let Some(token) = token else {
            continue;
        };
        tokens.push(token);
        rest.push_str(&query[last..w.start]);
        last = w.end;
    }
    rest.push_str(&query[last..]);
    if final_word {
        rest.push(' ');
    }
    if tokens.is_empty() {
        return TakenSearch {
            query: query.into(),
            tokens,
        };
    }
    let cleaned = collapse_spaces(&rest);
    let cleaned = cleaned.trim_start();
    TakenSearch {
        query: if final_word {
            cleaned.trim_end().into()
        } else {
            cleaned.into()
        },
        tokens,
    }
}

/// Runs of two or more whitespace characters as one space.
fn collapse_spaces(s: &str) -> String {
    let chars: Vec<char> = s.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < chars.len() {
        if chars[i].is_whitespace() {
            let mut j = i;
            while j < chars.len() && chars[j].is_whitespace() {
                j += 1;
            }
            if j - i >= 2 {
                out.push(' ');
            } else {
                out.push(chars[i]);
            }
            i = j;
        } else {
            out.push(chars[i]);
            i += 1;
        }
    }
    out
}
