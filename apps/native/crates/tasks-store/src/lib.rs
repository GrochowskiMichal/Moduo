//! The Tasks store (NT-4 onward): the device copy on SQLite, the reads' shapes, and the store that
//! holds one person's Tasks in one workspace. The server is a trait (`store::TasksServer`); the
//! PostgREST reads that answer it (NB-1) and the op calls (NB-2) live in `moduo-tasks-supabase`;
//! `ops`, `structure`, `templates`, `time` and `focus_run` keep the shapes they take and answer.
//! No GPUI: plain `cargo test`.

pub mod device_copy;
pub mod focus_run;
pub mod live;
pub mod ops;
pub mod reads;
pub mod store;
pub mod structure;
pub mod templates;
pub mod time;
