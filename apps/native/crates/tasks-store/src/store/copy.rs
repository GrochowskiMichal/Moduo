//! The store's side of the device copy (`store.ts` `hydrate`, `persist`): read once before any
//! read lands, written by the rows each table changed since the last write. Split from `mod` for
//! the 32 KB ratchet.
//!
//! The trap it exists for: **only changed rows are written.** A whole read names the rows it
//! changed (a row that landed equal to the held one isn't one), so a restore writes nothing new.
//! A write that failed, a copy that wasn't read, or a whole read from the server (first load and
//! the daily full read) makes the next write whole, so a copy that drifted heals once a day.

use moduo_sync_kernel::collection::{CollectionCopy, Touched};
use moduo_sync_kernel::landing::SyncRow;

use super::{Row, Store, TasksServer, SYNC_TABLES};
use crate::device_copy::{CopyMeta, CopyRow, CopyWrite, TableWrite, COPY_VERSION};

impl<S: TasksServer> Store<S> {
    /// The device copy may lack what the tables hold: every table's next write is whole.
    pub(super) fn mark_unwritten(&self) {
        for t in self.inner.borrow_mut().tables.values_mut() {
            t.mark_unwritten();
        }
    }

    /// Read the device copy into the tables, once. A copy from another version is read again
    /// from the server (its outbox stays in the file for NT-8).
    /// Every caller waits for the one read: a read racing it never lands before the copy.
    pub async fn hydrate(&self) {
        self.writes.hydrate_started.set(true);
        self.hydrated.get_or_init(|| self.hydrate_once()).await;
    }

    async fn hydrate_once(&self) {
        let copy = match &self.copies {
            Some(copies) => match copies.read(&self.user_id, &self.workspace_id).await {
                Ok(copy) => {
                    self.writes.copy_read.set(true);
                    copy
                }
                // Unreadable now: what it keeps waiting is merged in at every write until read.
                Err(_) => None,
            },
            None => {
                self.writes.copy_read.set(true);
                None
            }
        };
        if self.is_disposed() {
            // Late writes handed over meanwhile go to the copy (or the next store).
            let late = std::mem::take(&mut *self.writes.late.borrow_mut());
            for entry in late {
                self.hand_off(entry).await;
            }
            return;
        }
        let Some(copy) = copy else {
            // Whatever is on the device wasn't read: the first write is whole.
            self.mark_unwritten();
            self.adopt_outbox(&[]);
            return;
        };
        // Any version: what waited to sync still goes, first.
        if copy.meta.version != COPY_VERSION {
            self.mark_unwritten();
            self.adopt_outbox(&copy.outbox);
            return;
        }
        {
            let mut i = self.inner.borrow_mut();
            let mut has_rows = false;
            for t in &SYNC_TABLES {
                let Some(stored) = copy.tables.get(t.table.source().table) else {
                    continue;
                };
                let rows: Vec<Row> = stored
                    .rows
                    .iter()
                    .filter_map(|r| serde_json::from_str(&r.json).ok().map(Row))
                    .collect();
                has_rows |= !rows.is_empty();
                if let Some(table) = i.tables.get_mut(&t.table) {
                    // A live change that landed first is newer than the copy: it stays.
                    table.restore(CollectionCopy {
                        rows,
                        cursor: stored.cursor.clone(),
                    });
                }
            }
            i.rest_loaded = copy.meta.rest_loaded;
            i.full_read_at = copy.meta.full_read_at.unwrap_or(0);
            if has_rows {
                i.from_cache = true;
                i.loaded = true;
            }
        }
        self.adopt_outbox(&copy.outbox);
        self.changed();
    }

    /// Take what to write now (a dispose right after must not empty it); `when_persisted`
    /// writes it. Only the rows each table touched since the last write.
    pub fn persist_now(&self) {
        let mut i = self.inner.borrow_mut();
        if i.disposed || self.copies.is_none() {
            return;
        }
        // The outbox goes only when it changed here (a copy's entries this build can't read stay).
        let outbox = self.writes.dirty.replace(false).then(|| self.writes.rows());
        // Nothing read yet: don't overwrite a copy with an empty one; what waits still goes.
        if !i.loaded {
            if outbox.is_some() {
                i.writes.push(CopyWrite {
                    outbox,
                    ..CopyWrite::default()
                });
            }
            return;
        }
        let mut tables = Vec::new();
        for t in &SYNC_TABLES {
            let Some(table) = i.tables.get_mut(&t.table) else {
                continue;
            };
            let mut write = TableWrite {
                cursor: Some(table.cursor.clone()),
                ..TableWrite::default()
            };
            let copy_row = |r: &Row| CopyRow {
                id: r.id().to_string(),
                stamp: r.updated_at().map(str::to_string),
                json: r.0.to_string(),
            };
            match table.take_touched() {
                Some(Touched::All) => {
                    write.replace = true;
                    write.upserts = table.rows().values().map(copy_row).collect();
                }
                Some(Touched::Ids(ids)) => {
                    for id in ids {
                        match table.rows().get(&id) {
                            Some(row) => write.upserts.push(copy_row(row)),
                            None => write.deletes.push(id),
                        }
                    }
                }
                None => {}
            }
            tables.push((t.table.source().table.to_string(), write));
        }
        let meta = CopyMeta {
            version: COPY_VERSION,
            rest_loaded: i.rest_loaded,
            full_read_at: Some(i.full_read_at),
        };
        i.writes.push(CopyWrite {
            tables,
            meta: Some(meta),
            outbox,
        });
        // Written now: the throttle starts over.
        if let Some(due) = i.persist.due_at() {
            i.persist.take_due(due);
        }
    }

    /// Resolves once every write of the device copy asked for so far has landed. A write that
    /// fails (a full disk) is dropped: the next one carries the rows it touched again only if
    /// they change again, so a failed write asks for a whole one.
    pub async fn when_persisted(&self) {
        let Some(copies) = self.copies.clone() else {
            return;
        };
        loop {
            let next = {
                let mut i = self.inner.borrow_mut();
                if i.wiped {
                    i.writes.clear();
                }
                if i.writes.is_empty() {
                    None
                } else {
                    Some(i.writes.remove(0))
                }
            };
            let Some(mut write) = next else {
                return;
            };
            if let Some(ours) = write.outbox.take() {
                write.outbox = Some(self.merged_outbox(ours).await);
            }
            if copies
                .write(&self.user_id, &self.workspace_id, write)
                .await
                .is_err()
            {
                self.mark_unwritten();
                // Due again: the next `run` writes it whole.
                self.mark_dirty();
            }
        }
    }
}
