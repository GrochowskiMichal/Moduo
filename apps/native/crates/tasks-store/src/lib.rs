//! The Tasks store (NT-4 onward): the device copy on SQLite, the reads' shapes, and the store that
//! holds one person's Tasks in one workspace. The server is a trait (`store::TasksServer`); the
//! PostgREST reads that answer it live in `moduo-tasks-supabase` (NB-1). No GPUI: plain `cargo test`.

pub mod device_copy;
pub mod focus_run;
pub mod live;
pub mod ops;
pub mod reads;
pub mod store;
pub mod structure;
pub mod templates;
pub mod time;
