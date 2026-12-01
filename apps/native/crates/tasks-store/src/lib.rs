//! The Tasks store (NT-4 onward): the device copy on SQLite, the typed reads, and the store that
//! holds one person's Tasks in one workspace. No GPUI: plain `cargo test`.

pub mod device_copy;
pub mod focus_run;
pub mod live;
pub mod ops;
pub mod reads;
pub mod store;
pub mod structure;
pub mod templates;
pub mod time;
