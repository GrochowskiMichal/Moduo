//! The Tasks adapter for Supabase (NB-1, NB-2, specs/native-store-split.md): every PostgREST call
//! the Tasks store and commands make, behind their ports. `moduo-tasks-store` holds the device copy
//! and names the server only as a trait (`TasksServer`), `moduo-tasks-commands` likewise
//! (`CommandServer`, `ViewServer`); this crate answers both with the signed-in client
//! (`SupabaseTasks`), through the op calls that hold the `p_*` names (`ops`, `structure`,
//! `templates`, `time`, `focus_run`). A later backend is a sibling crate implementing the same
//! traits.
//!
//! Realtime lives here too (`live`, NB-3): the channels one store listens on and the parsers that
//! turn a Realtime change into the store's `TasksLiveEvent`.

mod commands;
pub mod focus_run;
pub mod live;
pub mod ops;
pub mod reads;
mod server;
pub mod structure;
pub mod templates;
pub mod time;

pub use server::{server_error, SupabaseTasks};
