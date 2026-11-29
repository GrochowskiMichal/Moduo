//! The device copy on SQLite (NT-4; the web one is `apps/app/src/lib/sync/cache.ts`).
//!
//! Traps it exists for:
//!   - **Customer data.** One file per person, `<data>/people/<user_id>/tasks.db`, only in the data
//!     folder (never the repo, never a log: no error here carries a row). An id that could leave
//!     the folder gets no file.
//!   - **Changed rows only.** The web copy rewrites ~10 MB per save. Here a write upserts and
//!     deletes the rows the collection touched, in one transaction: a crash or a failing write
//!     leaves the last complete copy.
//!   - **Another version keeps only the queue** (`store.ts` `hydrate`): its rows may lack fields this
//!     build reads, so they are read again; what waited to sync still goes.
//!   - **A wipe keeps waiting writes** (`kernel/registry.ts`): rows, cursors and meta go, the outbox
//!     stays under its person until they sign in here again.
//!   - **Off the UI thread.** Every SQLite call runs on one dedicated thread; callers await a reply.
//!   - **Throttled, not debounced** (`store.ts` `schedulePersist`): a steady stream of live changes
//!     must not put the write off for ever.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::thread;

use futures_channel::oneshot;
use moduo_sync_kernel::registry::{is_owned_by, owner_key, CopyStore};
use rusqlite::{params, Connection, OptionalExtension, Transaction};

/// Bumped when the stored shape changes: a copy from another version keeps only its outbox.
pub const COPY_VERSION: i64 = 1;
/// How long after a change the copy is written (`DEFAULT_TIMING.persistMs`).
pub const PERSIST_MS: i64 = 800;

const FILE: &str = "tasks.db";

/// One synced row as stored (its JSON is opaque here).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CopyRow {
    pub id: String,
    pub stamp: Option<String>,
    pub json: String,
}

/// One entry waiting to sync.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OutboxRow {
    pub id: String,
    pub json: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct CopyMeta {
    pub version: i64,
    /// Done, Won't do and Backlog tasks have been read.
    pub rest_loaded: bool,
    /// When everything was last read whole (ms).
    pub full_read_at: Option<i64>,
}

#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct TableCopy {
    pub rows: Vec<CopyRow>,
    pub cursor: Option<String>,
}

/// One workspace's copy as read.
#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct DeviceCopy {
    pub meta: CopyMeta,
    pub tables: BTreeMap<String, TableCopy>,
    pub outbox: Vec<OutboxRow>,
}

/// What changed in one table since the last write.
#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct TableWrite {
    /// The table was read whole: its stored rows go first.
    pub replace: bool,
    pub upserts: Vec<CopyRow>,
    pub deletes: Vec<String>,
    /// `Some`: the cursor to store (`Some(None)` clears it).
    pub cursor: Option<Option<String>>,
}

/// One write, applied in one transaction. `None` parts stay as stored.
#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct CopyWrite {
    pub tables: Vec<(String, TableWrite)>,
    pub meta: Option<CopyMeta>,
    /// The whole queue, in order.
    pub outbox: Option<Vec<OutboxRow>>,
}

#[derive(Debug)]
pub enum CopyError {
    /// A person id that could leave the data folder, or a key that isn't `person:workspace`.
    BadKey,
    /// A table name that isn't lower-case letters and underscores.
    BadTable,
    /// The writer thread is gone (with why it never started, when it didn't).
    Gone(Option<String>),
    Io(std::io::Error),
    Sqlite(rusqlite::Error),
}

impl fmt::Display for CopyError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::BadKey => f.write_str("device copy: bad person or key"),
            Self::BadTable => f.write_str("device copy: bad table name"),
            Self::Gone(None) => f.write_str("device copy: writer thread gone"),
            Self::Gone(Some(why)) => write!(f, "device copy: writer thread gone: {why}"),
            Self::Io(e) => write!(f, "device copy: {e}"),
            Self::Sqlite(e) => write!(f, "device copy: {e}"),
        }
    }
}

impl std::error::Error for CopyError {}

impl From<rusqlite::Error> for CopyError {
    fn from(e: rusqlite::Error) -> Self {
        Self::Sqlite(e)
    }
}

impl From<std::io::Error> for CopyError {
    fn from(e: std::io::Error) -> Self {
        Self::Io(e)
    }
}

type Job = Box<dyn FnOnce(&mut Files) + Send>;

/// The open files, owned by the writer thread.
struct Files {
    data_dir: PathBuf,
    open: HashMap<String, Connection>,
}

/// Every person's device copy on this device. Cheap to share behind an `Rc`; the work runs on
/// its own thread, which ends when this is dropped.
pub struct DeviceCopies {
    jobs: mpsc::Sender<Job>,
    /// Why the writer thread failed to start, if it did.
    spawn_error: Option<String>,
}

fn safe_user(user_id: &str) -> bool {
    !user_id.is_empty()
        && user_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn split_key(key: &str) -> Result<(&str, &str), CopyError> {
    key.split_once(':').ok_or(CopyError::BadKey)
}

impl Files {
    fn conn(&mut self, user_id: &str, create: bool) -> Result<Option<&mut Connection>, CopyError> {
        if !self.open.contains_key(user_id) {
            let dir = moduo_config::identity::person_dir(&self.data_dir, user_id)
                .filter(|_| safe_user(user_id))
                .ok_or(CopyError::BadKey)?;
            let path = dir.join(FILE);
            if !path.exists() {
                if !create {
                    return Ok(None);
                }
                std::fs::create_dir_all(&dir)?;
            }
            let conn = match open_file(&path) {
                Err(CopyError::Sqlite(e)) if is_damaged(&e) => {
                    // Unreadable: set it aside (never read again here) and start empty.
                    set_aside(&path)?;
                    open_file(&path)?
                }
                other => other?,
            };
            self.open.insert(user_id.to_string(), conn);
        }
        Ok(self.open.get_mut(user_id))
    }

    /// The people with a file, by folder name.
    fn people(&self) -> Vec<String> {
        let Ok(dir) = std::fs::read_dir(self.data_dir.join("people")) else {
            return vec![];
        };
        let mut people: Vec<String> = dir
            .filter_map(|e| e.ok())
            .filter(|e| e.path().join(FILE).is_file())
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|u| safe_user(u))
            .collect();
        people.sort();
        people
    }
}

fn is_damaged(e: &rusqlite::Error) -> bool {
    matches!(
        e.sqlite_error_code(),
        Some(rusqlite::ErrorCode::NotADatabase | rusqlite::ErrorCode::DatabaseCorrupt)
    )
}

/// Moves an unreadable file (and its WAL files) to `tasks.db.unreadable`.
fn set_aside(path: &Path) -> Result<(), CopyError> {
    for suffix in ["", "-wal", "-shm"] {
        let from = PathBuf::from(format!("{}{suffix}", path.display()));
        if from.exists() {
            std::fs::rename(&from, format!("{}.unreadable{suffix}", path.display()))?;
        }
    }
    Ok(())
}

fn open_file(path: &Path) -> Result<Connection, CopyError> {
    let conn = Connection::open(path)?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    // A sign-out's deletes leave nothing readable in free pages.
    conn.pragma_update(None, "secure_delete", "ON")?;
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS rows(tbl TEXT NOT NULL, workspace_id TEXT NOT NULL,
                   id TEXT NOT NULL, stamp TEXT, json TEXT NOT NULL,
                   PRIMARY KEY(tbl, workspace_id, id));
                 CREATE TABLE IF NOT EXISTS cursors(tbl TEXT NOT NULL, workspace_id TEXT NOT NULL,
                   cursor TEXT, PRIMARY KEY(tbl, workspace_id));
                 CREATE TABLE IF NOT EXISTS outbox(workspace_id TEXT NOT NULL, seq INTEGER NOT NULL,
                   entry_id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY(workspace_id, seq));
                 CREATE TABLE IF NOT EXISTS meta(workspace_id TEXT PRIMARY KEY,
                   rest_loaded INTEGER NOT NULL, full_read_at INTEGER, version INTEGER NOT NULL);",
    )?;
    Ok(conn)
}

/// After a wipe: nothing deleted stays in the WAL file.
fn checkpoint(conn: &Connection) -> Result<(), CopyError> {
    conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))?;
    Ok(())
}

fn workspaces(conn: &Connection) -> Result<Vec<String>, CopyError> {
    let mut stmt = conn.prepare(
        "SELECT workspace_id FROM meta UNION SELECT workspace_id FROM outbox
         UNION SELECT workspace_id FROM rows ORDER BY 1",
    )?;
    let ws = stmt
        .query_map([], |r| r.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(ws)
}

fn read_outbox(tx: &Connection, ws: &str) -> Result<Vec<OutboxRow>, CopyError> {
    let mut stmt =
        tx.prepare("SELECT entry_id, json FROM outbox WHERE workspace_id = ? ORDER BY seq")?;
    let rows = stmt
        .query_map([ws], |r| {
            Ok(OutboxRow {
                id: r.get(0)?,
                json: r.get(1)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

fn write_outbox(tx: &Transaction<'_>, ws: &str, outbox: &[OutboxRow]) -> Result<(), CopyError> {
    tx.execute("DELETE FROM outbox WHERE workspace_id = ?", [ws])?;
    let mut stmt =
        tx.prepare("INSERT INTO outbox(workspace_id, seq, entry_id, json) VALUES (?, ?, ?, ?)")?;
    for (seq, e) in outbox.iter().enumerate() {
        stmt.execute(params![ws, seq as i64, e.id, e.json])?;
    }
    Ok(())
}

/// Rows, cursors and meta go; the outbox stays.
fn drop_rows(tx: &Transaction<'_>, ws: &str) -> Result<(), CopyError> {
    tx.execute("DELETE FROM rows WHERE workspace_id = ?", [ws])?;
    tx.execute("DELETE FROM cursors WHERE workspace_id = ?", [ws])?;
    tx.execute("DELETE FROM meta WHERE workspace_id = ?", [ws])?;
    Ok(())
}

fn drop_all(tx: &Transaction<'_>, ws: &str) -> Result<(), CopyError> {
    drop_rows(tx, ws)?;
    tx.execute("DELETE FROM outbox WHERE workspace_id = ?", [ws])?;
    Ok(())
}

fn valid_table(name: &str) -> bool {
    !name.is_empty() && name.chars().all(|c| c.is_ascii_lowercase() || c == '_')
}

fn apply(conn: &mut Connection, ws: &str, write: &CopyWrite) -> Result<(), CopyError> {
    // One transaction: anything that fails part way lands nothing.
    let tx = conn.transaction()?;
    if write
        .meta
        .as_ref()
        .is_some_and(|m| m.version == COPY_VERSION)
        && !is_current(&tx, ws)?
    {
        // Another version's rows and cursors must not come back beside this one's.
        drop_rows(&tx, ws)?;
    }
    for (tbl, change) in &write.tables {
        if !valid_table(tbl) {
            return Err(CopyError::BadTable);
        }
        if change.replace {
            tx.execute(
                "DELETE FROM rows WHERE tbl = ? AND workspace_id = ?",
                [tbl, ws],
            )?;
        }
        {
            let mut del = tx
                .prepare_cached("DELETE FROM rows WHERE tbl = ? AND workspace_id = ? AND id = ?")?;
            for id in &change.deletes {
                del.execute(params![tbl, ws, id])?;
            }
            let mut up = tx.prepare_cached(
                "INSERT INTO rows(tbl, workspace_id, id, stamp, json) VALUES (?, ?, ?, ?, ?)
                 ON CONFLICT(tbl, workspace_id, id) DO UPDATE SET stamp = excluded.stamp, json = excluded.json",
            )?;
            for r in &change.upserts {
                up.execute(params![tbl, ws, r.id, r.stamp, r.json])?;
            }
        }
        if let Some(cursor) = &change.cursor {
            tx.execute(
                "INSERT INTO cursors(tbl, workspace_id, cursor) VALUES (?, ?, ?)
                 ON CONFLICT(tbl, workspace_id) DO UPDATE SET cursor = excluded.cursor",
                params![tbl, ws, cursor],
            )?;
        }
    }
    if let Some(m) = &write.meta {
        tx.execute(
            "INSERT INTO meta(workspace_id, rest_loaded, full_read_at, version) VALUES (?, ?, ?, ?)
             ON CONFLICT(workspace_id) DO UPDATE SET rest_loaded = excluded.rest_loaded,
               full_read_at = excluded.full_read_at, version = excluded.version",
            params![ws, m.rest_loaded, m.full_read_at, m.version],
        )?;
    }
    if let Some(outbox) = &write.outbox {
        write_outbox(&tx, ws, outbox)?;
    }
    tx.commit()?;
    Ok(())
}

/// Whether the stored meta is this version's (none stored counts as current only when no rows are).
fn is_current(tx: &Connection, ws: &str) -> Result<bool, CopyError> {
    let version: Option<i64> = tx
        .query_row(
            "SELECT version FROM meta WHERE workspace_id = ?",
            [ws],
            |r| r.get(0),
        )
        .optional()?;
    Ok(match version {
        Some(v) => v == COPY_VERSION,
        None => !tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM rows WHERE workspace_id = ?)
               OR EXISTS(SELECT 1 FROM cursors WHERE workspace_id = ?)",
            [ws, ws],
            |r| r.get::<_, bool>(0),
        )?,
    })
}

fn read(conn: &mut Connection, ws: &str) -> Result<Option<DeviceCopy>, CopyError> {
    let tx = conn.transaction()?;
    let meta = tx
        .query_row(
            "SELECT version, rest_loaded, full_read_at FROM meta WHERE workspace_id = ?",
            [ws],
            |r| {
                Ok(CopyMeta {
                    version: r.get(0)?,
                    rest_loaded: r.get(1)?,
                    full_read_at: r.get(2)?,
                })
            },
        )
        .optional()?;
    let outbox = read_outbox(&tx, ws)?;
    let Some(meta) = meta.filter(|m| m.version == COPY_VERSION) else {
        // Another version (or a cut-down copy): only what waits to sync.
        let has_rows: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM rows WHERE workspace_id = ?)",
            [ws],
            |r| r.get(0),
        )?;
        if outbox.is_empty() && !has_rows {
            return Ok(None);
        }
        // Read again from the server: the old rows, cursors and meta go now.
        drop_rows(&tx, ws)?;
        tx.commit()?;
        return Ok(Some(DeviceCopy {
            outbox,
            ..DeviceCopy::default()
        }));
    };
    let mut tables: BTreeMap<String, TableCopy> = BTreeMap::new();
    {
        let mut stmt = tx.prepare("SELECT tbl, cursor FROM cursors WHERE workspace_id = ?")?;
        for c in stmt.query_map([ws], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?))
        })? {
            let (tbl, cursor) = c?;
            tables.entry(tbl).or_default().cursor = cursor;
        }
        let mut stmt = tx.prepare(
            "SELECT tbl, id, stamp, json FROM rows WHERE workspace_id = ? ORDER BY tbl, id",
        )?;
        for r in stmt.query_map([ws], |r| {
            Ok((
                r.get::<_, String>(0)?,
                CopyRow {
                    id: r.get(1)?,
                    stamp: r.get(2)?,
                    json: r.get(3)?,
                },
            ))
        })? {
            let (tbl, row) = r?;
            tables.entry(tbl).or_default().rows.push(row);
        }
    }
    Ok(Some(DeviceCopy {
        meta,
        tables,
        outbox,
    }))
}

impl DeviceCopies {
    /// The copies under `data_dir` (tests pass a temporary folder).
    pub fn open(data_dir: PathBuf) -> Self {
        let (jobs, rx) = mpsc::channel::<Job>();
        let spawn_error = thread::Builder::new()
            .name("moduo-device-copy".into())
            .spawn(move || {
                let mut files = Files {
                    data_dir,
                    open: HashMap::new(),
                };
                for job in rx {
                    job(&mut files);
                }
            })
            .err()
            .map(|e| e.to_string());
        Self { jobs, spawn_error }
    }

    /// This build's data folder; `None` without a home folder.
    pub fn for_this_build() -> Option<Self> {
        moduo_config::identity::current_data_dir().map(Self::open)
    }

    /// The file a person's copy lives in.
    pub fn file_of(data_dir: &Path, user_id: &str) -> Option<PathBuf> {
        moduo_config::identity::person_dir(data_dir, user_id).map(|d| d.join(FILE))
    }

    async fn call<T: Send + 'static>(
        &self,
        f: impl FnOnce(&mut Files) -> Result<T, CopyError> + Send + 'static,
    ) -> Result<T, CopyError> {
        let (tx, rx) = oneshot::channel();
        self.jobs
            .send(Box::new(move |files| {
                let _ = tx.send(f(files));
            }))
            .map_err(|_| CopyError::Gone(self.spawn_error.clone()))?;
        rx.await.map_err(|_| CopyError::Gone(None))?
    }

    /// One workspace's copy; `None` when there is none.
    pub async fn read(
        &self,
        user_id: &str,
        workspace_id: &str,
    ) -> Result<Option<DeviceCopy>, CopyError> {
        let (user, ws) = (user_id.to_string(), workspace_id.to_string());
        self.call(move |files| match files.conn(&user, false)? {
            Some(conn) => read(conn, &ws),
            None => Ok(None),
        })
        .await
    }

    /// How many writes wait in this person's copies, every workspace: a count, no table read.
    pub async fn waiting_count(&self, user_id: &str) -> Result<usize, CopyError> {
        let user = user_id.to_string();
        self.call(move |files| match files.conn(&user, false)? {
            Some(conn) => {
                let n: i64 = conn.query_row("SELECT count(*) FROM outbox", [], |r| r.get(0))?;
                Ok(usize::try_from(n).unwrap_or(0))
            }
            None => Ok(0),
        })
        .await
    }

    /// The ids of the writes waiting in this person's copies, as (workspace, entry id): no
    /// table read.
    pub async fn waiting_ids(&self, user_id: &str) -> Result<Vec<(String, String)>, CopyError> {
        let user = user_id.to_string();
        self.call(move |files| match files.conn(&user, false)? {
            Some(conn) => {
                let mut stmt =
                    conn.prepare("SELECT workspace_id, entry_id FROM outbox ORDER BY 1, seq")?;
                let ids = stmt
                    .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
                    .collect::<Result<Vec<_>, _>>()?;
                Ok(ids)
            }
            None => Ok(vec![]),
        })
        .await
    }

    /// Apply one write in one transaction.
    pub async fn write(
        &self,
        user_id: &str,
        workspace_id: &str,
        write: CopyWrite,
    ) -> Result<(), CopyError> {
        let (user, ws) = (user_id.to_string(), workspace_id.to_string());
        self.call(move |files| {
            let conn = files.conn(&user, true)?.ok_or(CopyError::BadKey)?;
            apply(conn, &ws, &write)
        })
        .await
    }
}

impl CopyStore<OutboxRow> for DeviceCopies {
    type Error = CopyError;

    async fn keys(&self) -> Result<Vec<String>, CopyError> {
        self.call(|files| {
            let mut keys = vec![];
            for user in files.people() {
                // A file that won't open is skipped: one damaged file must not stop the wipe.
                let Ok(Some(conn)) = files.conn(&user, false) else {
                    continue;
                };
                let Ok(ws) = workspaces(conn) else {
                    continue;
                };
                keys.extend(ws.iter().map(|ws| owner_key(&user, ws)));
            }
            Ok(keys)
        })
        .await
    }

    async fn keep_only_waiting(
        &self,
        key: &str,
        in_memory: &[OutboxRow],
        handled: &HashSet<String>,
    ) -> Result<Option<usize>, CopyError> {
        let (user, ws) = split_key(key)?;
        let (user, ws) = (user.to_string(), ws.to_string());
        let in_memory = in_memory.to_vec();
        let handled = handled.clone();
        self.call(move |files| {
            let Some(conn) = files.conn(&user, !in_memory.is_empty())? else {
                return Ok(Some(0));
            };
            // Read and cut down in one transaction: nothing lands between them.
            let tx = conn.transaction()?;
            let mut seen = HashSet::new();
            let outbox: Vec<OutboxRow> = read_outbox(&tx, &ws)?
                .into_iter()
                .chain(in_memory)
                .filter(|e| seen.insert(e.id.clone()))
                .filter(|e| !handled.contains(&e.id))
                .collect();
            if outbox.is_empty() {
                drop_all(&tx, &ws)?;
            } else {
                drop_rows(&tx, &ws)?;
                write_outbox(&tx, &ws, &outbox)?;
            }
            tx.commit()?;
            checkpoint(conn)?;
            Ok(Some(outbox.len()))
        })
        .await
    }

    async fn delete_where(&self, matches: &dyn Fn(&str) -> bool) -> Result<(), CopyError> {
        let doomed: Vec<String> = CopyStore::<OutboxRow>::keys(self)
            .await?
            .into_iter()
            .filter(|k| matches(k))
            .collect();
        self.call(move |files| {
            for key in &doomed {
                let (user, ws) = split_key(key)?;
                if let Some(conn) = files.conn(user, false)? {
                    let tx = conn.transaction()?;
                    drop_all(&tx, ws)?;
                    tx.commit()?;
                    checkpoint(conn)?;
                }
            }
            Ok(())
        })
        .await
    }

    async fn clear(&self) -> Result<(), CopyError> {
        CopyStore::<OutboxRow>::delete_where(self, &|_| true).await
    }
}

/// The same copies, shared by the stores and the person lifecycle.
impl CopyStore<OutboxRow> for std::rc::Rc<DeviceCopies> {
    type Error = CopyError;

    async fn keys(&self) -> Result<Vec<String>, CopyError> {
        CopyStore::<OutboxRow>::keys(&**self).await
    }

    async fn keep_only_waiting(
        &self,
        key: &str,
        in_memory: &[OutboxRow],
        handled: &HashSet<String>,
    ) -> Result<Option<usize>, CopyError> {
        (**self).keep_only_waiting(key, in_memory, handled).await
    }

    async fn delete_where(&self, matches: &dyn Fn(&str) -> bool) -> Result<(), CopyError> {
        CopyStore::<OutboxRow>::delete_where(&**self, matches).await
    }

    async fn clear(&self) -> Result<(), CopyError> {
        CopyStore::<OutboxRow>::clear(&**self).await
    }
}

/// Whether a key is this person's (re-exported for the store).
pub fn is_key_of(key: &str, user_id: &str) -> bool {
    is_owned_by(key, user_id)
}

/// When the next write is due: the first change after a write schedules it `ms` later, and
/// later changes never move it (a debounce would, for ever, in a busy workspace).
#[derive(Clone, Debug)]
pub struct Throttle {
    ms: i64,
    due: Option<i64>,
}

impl Throttle {
    pub fn new(ms: i64) -> Self {
        Self { ms, due: None }
    }

    /// Something changed at `now`.
    pub fn changed(&mut self, now: i64) {
        self.due.get_or_insert(now + self.ms);
    }

    pub fn due_at(&self) -> Option<i64> {
        self.due
    }

    /// Whether a write is due at `now`; if so it counts as written.
    pub fn take_due(&mut self, now: i64) -> bool {
        match self.due {
            Some(at) if at <= now => {
                self.due = None;
                true
            }
            _ => false,
        }
    }
}

impl Default for Throttle {
    fn default() -> Self {
        Self::new(PERSIST_MS)
    }
}
