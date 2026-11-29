//! The Tasks reads (NT-5, `runtime.web.tasks.ts` `SYNC_SOURCES` to `searchTasksOnServer`): the 19
//! synced tables read whole, open then rest, or as a delta by keyset; tombstones for the
//! hard-delete tables; the id list for the access check; the grant feed; server search.
//!
//! The traps this file exists for:
//! - PostgREST cuts every answer at 1000 rows without a word, so every read pages by key and asks
//!   for one row past its cap: more than the cap is a `Truncation` the store shows, never a quiet loss.
//! - Rows you lose access to never appear in a delta (`sync_ids` and the grant feed are for that),
//!   and a hard-delete table's deletes are only in `sync_tombstones`: its two streams share one
//!   cursor that stops at the earlier cut.
//! - Every read is filtered by workspace and never retried (the store tries again itself, and a
//!   lost network must read as Offline at once). Only the signed-in person's client: no writes here.

use moduo_contracts::model::TaskQueueEntry;
use moduo_contracts::task_rows::RowError;
use moduo_supabase::{Client, Error, Order, Query};
use moduo_sync_kernel::collection::Truncation;
use moduo_sync_kernel::delta::{delta_cursor, keyset_after, newest_stamp, Stream};
use serde_json::{json, Value};

/// PostgREST's per-request row ceiling (`db-max-rows`, `paged-select.ts`).
pub const PGRST_MAX_ROWS: usize = 1000;
/// One delta read; past it the store reads again from where it stopped.
pub const SYNC_DELTA_CAP: usize = 5000;
/// The access check: every live id of a table.
pub const SYNC_IDS_CAP: usize = 50000;
/// Done, Won't do and Backlog tasks, read after the open ones.
pub const CLOSED_TASKS_CAP: usize = 20000;
/// How many ids one `id=in.(…)` read carries.
pub const IDS_PER_READ: usize = 150;
/// The open categories (TV-D9): what the store reads first.
pub const OPEN_CATEGORIES: [&str; 2] = ["todo", "in_progress"];

/// One synced table, as the store names it (`SyncTableName`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum SyncTable {
    Tasks,
    Buckets,
    Statuses,
    Completions,
    Tags,
    Comments,
    Queue,
    TagLinks,
    Relations,
    Areas,
    Sections,
    Teams,
    TeamMembers,
    Sessions,
    Reminders,
    Waiting,
    Views,
    AgentSessions,
    Attachments,
}

/// Where a table is read from (`SyncSource`, without the mapper: the caller passes it).
#[derive(Clone, Copy, Debug)]
pub struct Source {
    pub table: &'static str,
    pub select: &'static str,
    pub cap: usize,
    /// A hard-delete table: no `deleted_at`, its deletes are in `sync_tombstones`.
    pub tombstones: bool,
    /// The truncation scope (a plural noun the UI shows).
    pub scope: &'static str,
    /// Extra `eq` filters.
    pub filter: &'static [(&'static str, &'static str)],
}

const fn src(table: &'static str, cap: usize, scope: &'static str) -> Source {
    Source {
        table,
        select: "*",
        cap,
        tombstones: false,
        scope,
        filter: &[],
    }
}

const fn graves(mut s: Source) -> Source {
    s.tombstones = true;
    s
}

impl SyncTable {
    pub const ALL: [SyncTable; 19] = [
        SyncTable::Tasks,
        SyncTable::Buckets,
        SyncTable::Statuses,
        SyncTable::Completions,
        SyncTable::Tags,
        SyncTable::Comments,
        SyncTable::Queue,
        SyncTable::TagLinks,
        SyncTable::Relations,
        SyncTable::Areas,
        SyncTable::Sections,
        SyncTable::Teams,
        SyncTable::TeamMembers,
        SyncTable::Sessions,
        SyncTable::Reminders,
        SyncTable::Waiting,
        SyncTable::Views,
        SyncTable::AgentSessions,
        SyncTable::Attachments,
    ];

    pub const fn source(self) -> Source {
        match self {
            SyncTable::Tasks => src("tasks", 5000, "tasks"),
            SyncTable::Buckets => src("buckets", 500, "buckets"),
            SyncTable::Statuses => src("project_statuses", 10000, "statuses"),
            SyncTable::Completions => src("task_completions", 20000, "completions"),
            SyncTable::Tags => src("tags", 1000, "tags"),
            SyncTable::Comments => Source {
                select: "id,entity_id,updated_at,deleted_at",
                filter: &[("entity_type", "task")],
                ..src("comments", 20000, "comments")
            },
            SyncTable::Queue => graves(src("task_queue", 5000, "queued tasks")),
            SyncTable::TagLinks => graves(src("tag_links", 10000, "tag assignments")),
            SyncTable::Relations => graves(src("task_relations", 10000, "task dependencies")),
            SyncTable::Areas => src("areas", 500, "areas"),
            SyncTable::Sections => src("sections", 10000, "sections"),
            SyncTable::Teams => src("teams", 500, "teams"),
            SyncTable::TeamMembers => src("team_members", 5000, "team members"),
            SyncTable::Sessions => src("task_sessions", 20000, "work sessions"),
            SyncTable::Reminders => src("task_reminders", 10000, "reminders"),
            SyncTable::Waiting => src("task_waiting", 10000, "waiting entries"),
            SyncTable::Views => src("task_views", 2000, "saved views"),
            SyncTable::AgentSessions => src("agent_sessions", 10000, "agent sessions"),
            SyncTable::Attachments => Source {
                select: "id,entity_id,status,updated_at,deleted_at",
                filter: &[("entity_type", "task"), ("status", "ready")],
                ..src("attachments", 20000, "attachments")
            },
        }
    }
}

/// Tasks' first load comes in two parts.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Part {
    /// To do and In progress.
    Open,
    /// Everything else (Done, Won't do, Backlog), read after the open ones.
    Rest,
}

/// What to read (`SyncReadInput`).
#[derive(Clone, Debug)]
pub struct ReadInput {
    pub workspace_id: String,
    pub table: SyncTable,
    /// `None`: the live rows. A server stamp: every row changed at or after it, deleted ones too.
    pub since: Option<String>,
    /// Tasks, first load only.
    pub part: Option<Part>,
    /// Only these rows (live ones): what the access check found you can see now.
    pub ids: Option<Vec<String>>,
}

impl ReadInput {
    pub fn new(workspace_id: &str, table: SyncTable) -> Self {
        ReadInput {
            workspace_id: workspace_id.into(),
            table,
            since: None,
            part: None,
            ids: None,
        }
    }

    pub fn since(mut self, stamp: &str) -> Self {
        self.since = Some(stamp.into());
        self
    }

    pub fn part(mut self, part: Part) -> Self {
        self.part = Some(part);
        self
    }

    pub fn ids(mut self, ids: Vec<String>) -> Self {
        self.ids = Some(ids);
        self
    }
}

/// What a read gives back (`SyncReadResult`).
#[derive(Clone, Debug, PartialEq)]
pub struct ReadResult<R> {
    /// Live rows, mapped (rows that couldn't be read are dropped).
    pub rows: Vec<R>,
    /// Ids of rows deleted since `since` (soft deletes, or tombstones of hard ones).
    pub deleted: Vec<String>,
    /// The next delta's cursor: the newest stamp read, or the earlier cut of two streams.
    pub max_updated_at: Option<String>,
    /// Set when the read stopped at its ceiling.
    pub truncated: Option<Truncation>,
}

/// Every live id of a table (`SyncIdsResult`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct IdsResult {
    pub ids: Vec<String>,
    pub complete: bool,
}

/// One change in who sees what (`AccessChange`). It names the thing, never its contents.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AccessChange {
    pub id: String,
    /// Read laxly: a type this build doesn't know is `Workspace` (check everything).
    pub resource_type: moduo_contracts::vocab::AccessChangeResource,
    pub resource_id: String,
    pub changed_at: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AccessResult {
    pub changes: Vec<AccessChange>,
    /// The next read's cursor.
    pub max_changed_at: Option<String>,
    pub supported: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SearchResult {
    /// Matching task ids, newest change first.
    pub ids: Vec<String>,
    pub supported: bool,
}

fn str_at<'a>(row: &'a Value, key: &str) -> Option<&'a str> {
    row.get(key).and_then(Value::as_str)
}

/// The key as text, whatever its JSON type (`String(row[key])`).
fn text_at(row: &Value, key: &str) -> String {
    match row.get(key) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Null) | None => String::new(),
        Some(v) => v.to_string(),
    }
}

/// Map rows, dropping the ones that don't read (`mapKnownRows`).
pub fn map_known_rows<R>(rows: Vec<Value>, map: impl Fn(&Value) -> Result<R, RowError>) -> Vec<R> {
    rows.iter().filter_map(|r| map(r).ok()).collect()
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum By {
    Id,
    Stamp,
}

struct Keyed {
    rows: Vec<Value>,
    truncation: Option<Truncation>,
}

/// Page a query by key up to `cap` rows (`readByKey`): by `key` (a first load) or by
/// (`stamp`, `key`) (a delta). One row past the cap tells "there is more" without a count.
async fn read_by_key(
    build: impl Fn() -> Query,
    by: By,
    cap: usize,
    scope: &str,
    stamp: &str,
    key: &str,
) -> Result<Keyed, Error> {
    let mut rows: Vec<Value> = Vec::new();
    let mut last: Option<(String, String)> = None;
    while rows.len() <= cap {
        let want = PGRST_MAX_ROWS.min(cap + 1 - rows.len());
        let mut q = build();
        if by == By::Id {
            if let Some((id, _)) = &last {
                q = q.gt(key, id);
            }
            q = q.order(key, Order::Asc);
        } else {
            if let Some((id, at)) = &last {
                q = q.or(&keyset_after(stamp, key, at, id));
            }
            q = q.order(stamp, Order::Asc).order(key, Order::Asc);
        }
        let batch: Vec<Value> = q.limit(want).fetch().await?;
        let n = batch.len();
        if let Some(tail) = batch.last() {
            last = Some((text_at(tail, key), text_at(tail, stamp)));
        }
        rows.extend(batch);
        if n < want {
            break;
        }
    }
    if rows.len() <= cap {
        return Ok(Keyed {
            rows,
            truncation: None,
        });
    }
    rows.truncate(cap);
    Ok(Keyed {
        rows,
        truncation: Some(Truncation {
            scope: scope.into(),
            shown: cap,
            total: None,
        }),
    })
}

fn base(client: &Client, source: Source, workspace_id: &str, select: &str) -> Query {
    let mut q = client
        .from(source.table)
        .select(select)
        .eq("workspace_id", workspace_id);
    for (column, value) in source.filter {
        q = q.eq(column, value);
    }
    q
}

/// Read a table as JSON rows (`syncReadTable` before mapping).
pub async fn read_raw(client: &Client, input: &ReadInput) -> Result<ReadResult<Value>, Error> {
    let source = input.table.source();
    let ws = input.workspace_id.as_str();
    // Live rows only: soft-deleted ones are skipped; a tombstoned table has none.
    let live = |q: Query| {
        if source.tombstones {
            q
        } else {
            q.is_null("deleted_at")
        }
    };

    if let (true, Some(since), None) = (source.tombstones, &input.since, &input.ids) {
        return read_tombstoned_changes(client, source, ws, since).await;
    }

    if let Some(ids) = &input.ids {
        let mut rows = Vec::new();
        for chunk in ids.chunks(IDS_PER_READ) {
            let chunk: Vec<&str> = chunk.iter().map(String::as_str).collect();
            let batch: Vec<Value> = live(base(client, source, ws, source.select).in_("id", &chunk))
                .limit(PGRST_MAX_ROWS)
                .fetch()
                .await?;
            rows.extend(batch);
        }
        return Ok(ReadResult {
            rows,
            deleted: Vec::new(),
            max_updated_at: None,
            truncated: None,
        });
    }

    let since = input.since.as_deref();
    let part = match (input.table, input.part, since) {
        (SyncTable::Tasks, Some(p), None) => Some(p),
        _ => None,
    };
    let cap = if since.is_some() {
        source.cap.max(SYNC_DELTA_CAP)
    } else if part == Some(Part::Rest) {
        CLOSED_TASKS_CAP
    } else {
        source.cap
    };
    let build = || {
        let q = base(client, source, ws, source.select);
        let q = match since {
            Some(s) => q.gte("updated_at", s),
            None => live(q),
        };
        let col = "status_category";
        match part {
            Some(Part::Open) => q.in_(col, &OPEN_CATEGORIES),
            Some(Part::Rest) => q.or(&format!(
                "{col}.is.null,{col}.not.in.({})",
                OPEN_CATEGORIES.join(",")
            )),
            None => q,
        }
    };
    let by = if since.is_some() { By::Stamp } else { By::Id };
    let res = read_by_key(build, by, cap, source.scope, "updated_at", "id").await?;
    let max_updated_at = newest_stamp(&res.rows, |r| str_at(r, "updated_at"));
    let mut rows = Vec::new();
    let mut deleted = Vec::new();
    for row in res.rows {
        let gone = row.get("deleted_at").is_some_and(|d| match d {
            // JS truthiness: null, false, 0 and "" are not deleted.
            Value::Null | Value::Bool(false) => false,
            Value::String(s) => !s.is_empty(),
            Value::Number(n) => n.as_f64() != Some(0.0),
            _ => true,
        });
        if gone {
            if let Some(id) = str_at(&row, "id") {
                deleted.push(id.to_string());
            }
        } else {
            rows.push(row);
        }
    }
    Ok(ReadResult {
        rows,
        deleted,
        max_updated_at,
        truncated: res.truncation,
    })
}

/// Read a table and map its rows; rows that don't read are dropped.
pub async fn read<R>(
    client: &Client,
    input: &ReadInput,
    map: impl Fn(&Value) -> Result<R, RowError>,
) -> Result<ReadResult<R>, Error> {
    let raw = read_raw(client, input).await?;
    Ok(ReadResult {
        rows: map_known_rows(raw.rows, map),
        deleted: raw.deleted,
        max_updated_at: raw.max_updated_at,
        truncated: raw.truncated,
    })
}

/// A hard-delete table's changes (TV-D11b): rows stamped since, plus its tombstones.
async fn read_tombstoned_changes(
    client: &Client,
    source: Source,
    ws: &str,
    since: &str,
) -> Result<ReadResult<Value>, Error> {
    let rows = read_by_key(
        || base(client, source, ws, source.select).gte("updated_at", since),
        By::Stamp,
        source.cap.max(SYNC_DELTA_CAP),
        source.scope,
        "updated_at",
        "id",
    )
    .await?;
    let graves = read_by_key(
        || {
            client
                .from("sync_tombstones")
                .select("row_id,deleted_at")
                .eq("workspace_id", ws)
                .eq("table_name", source.table)
                .gte("deleted_at", since)
        },
        By::Stamp,
        SYNC_DELTA_CAP,
        source.scope,
        "deleted_at",
        "row_id",
    )
    .await?;
    let stream = |rows: &[Value], col: &str, cut: bool| Stream {
        stamps: rows
            .iter()
            .map(|r| str_at(r, col).map(str::to_string))
            .collect(),
        cut,
    };
    let max_updated_at = delta_cursor(
        &stream(&rows.rows, "updated_at", rows.truncation.is_some()),
        &stream(&graves.rows, "deleted_at", graves.truncation.is_some()),
    );
    // A row deleted and made again under the same id would be both; the live row wins.
    let live: std::collections::HashSet<String> =
        rows.rows.iter().map(|r| text_at(r, "id")).collect();
    let deleted = graves
        .rows
        .iter()
        .map(|g| text_at(g, "row_id"))
        .filter(|id| !live.contains(id))
        .collect();
    Ok(ReadResult {
        rows: rows.rows,
        deleted,
        max_updated_at,
        truncated: rows.truncation.or(graves.truncation),
    })
}

/// Every live id of a table the reader can see (`syncIdsOf`): the access check.
pub async fn sync_ids(
    client: &Client,
    workspace_id: &str,
    table: SyncTable,
) -> Result<IdsResult, Error> {
    let source = table.source();
    let res = read_by_key(
        || {
            let q = base(client, source, workspace_id, "id");
            if source.tombstones {
                q
            } else {
                q.is_null("deleted_at")
            }
        },
        By::Id,
        SYNC_IDS_CAP,
        source.scope,
        "updated_at",
        "id",
    )
    .await?;
    Ok(IdsResult {
        ids: res.rows.iter().map(|r| text_at(r, "id")).collect(),
        complete: res.truncation.is_none(),
    })
}

/// The grant feed (`readAccessChanges`): with `since` `None`, only the newest stamp (a
/// session's starting point); else every change since, paged by (`changed_at`, `id`).
pub async fn access_changes(
    client: &Client,
    workspace_id: &str,
    since: Option<&str>,
) -> Result<AccessResult, Error> {
    let Some(since) = since else {
        let rows: Vec<Value> = client
            .from("access_changes")
            .select("changed_at")
            .eq("workspace_id", workspace_id)
            .order("changed_at", Order::Desc)
            .limit(1)
            .fetch()
            .await?;
        return Ok(AccessResult {
            changes: Vec::new(),
            max_changed_at: rows
                .first()
                .and_then(|r| str_at(r, "changed_at"))
                .map(str::to_string),
            supported: true,
        });
    };
    let res = read_by_key(
        || {
            client
                .from("access_changes")
                .select("id,resource_type,resource_id,changed_at")
                .eq("workspace_id", workspace_id)
                .gte("changed_at", since)
        },
        By::Stamp,
        SYNC_DELTA_CAP,
        "access changes",
        "changed_at",
        "id",
    )
    .await?;
    let mut changes = Vec::new();
    let mut max_changed_at = None;
    for row in &res.rows {
        let (Some(kind), Some(resource)) =
            (str_at(row, "resource_type"), str_at(row, "resource_id"))
        else {
            continue;
        };
        let changed_at = str_at(row, "changed_at").unwrap_or_default().to_string();
        if !changed_at.is_empty() {
            max_changed_at = Some(changed_at.clone());
        }
        changes.push(AccessChange {
            id: text_at(row, "id"),
            resource_type: moduo_contracts::vocab::AccessChangeResource::normalize(kind),
            resource_id: resource.into(),
            changed_at,
        });
    }
    Ok(AccessResult {
        changes,
        max_changed_at,
        supported: true,
    })
}

/// `tasks_search` (TV-D11b, GS-4): ids of the tasks you can see whose words start with every word.
pub async fn search_tasks(
    client: &Client,
    workspace_id: &str,
    query: &str,
    limit: usize,
) -> Result<SearchResult, Error> {
    let data: Value = client
        .rpc(
            "tasks_search",
            json!({"p_workspace_id": workspace_id, "p_query": query, "p_limit": limit}),
        )
        .await?;
    let ids = data
        .as_array()
        .map(|rows| {
            rows.iter()
                .filter_map(|r| r.as_str().or_else(|| str_at(r, "id")))
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();
    Ok(SearchResult {
        ids,
        supported: true,
    })
}

fn code_and_message(e: Option<&Error>) -> Option<(&str, &str)> {
    match e? {
        Error::Refused { code, message, .. } => Some((code.as_deref().unwrap_or(""), message)),
        _ => None,
    }
}

/// `word` in `text` as a whole word (`\b…\b`).
fn has_word(text: &str, word: &str) -> bool {
    let is_word = |c: char| c.is_ascii_alphanumeric() || c == '_';
    !word.is_empty()
        && text.match_indices(word).any(|(i, _)| {
            let before = text[..i].chars().next_back();
            let after = text[i + word.len()..].chars().next();
            !before.is_some_and(is_word) && !after.is_some_and(is_word)
        })
}

/// PostgREST's or Postgres's "no such column" for `column` (a database before its migration).
pub fn is_missing_column(e: Option<&Error>, column: &str) -> bool {
    code_and_message(e)
        .is_some_and(|(code, msg)| (code == "PGRST204" || code == "42703") && has_word(msg, column))
}

/// PostgREST's "no such function" for `name`.
pub fn is_missing_function(e: Option<&Error>, name: &str) -> bool {
    code_and_message(e)
        .is_some_and(|(code, msg)| (code == "PGRST202" || code == "42883") && msg.contains(name))
}

/// PostgREST's or Postgres's "no such table" for `table`.
pub fn is_missing_table(e: Option<&Error>, table: &str) -> bool {
    code_and_message(e)
        .is_some_and(|(code, msg)| (code == "PGRST205" || code == "42P01") && msg.contains(table))
}

/// The queue's order: by person, then position bytewise (as the database's `C` collation), then id.
pub fn sort_queue_entries(mut entries: Vec<TaskQueueEntry>) -> Vec<TaskQueueEntry> {
    entries.sort_by(|a, b| {
        (a.user_id.as_bytes(), a.position.as_bytes(), a.id.as_bytes()).cmp(&(
            b.user_id.as_bytes(),
            b.position.as_bytes(),
            b.id.as_bytes(),
        ))
    });
    entries
}
