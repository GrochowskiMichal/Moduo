//! The Tasks adapter for Supabase (NB-1, specs/native-store-split.md): every PostgREST call the
//! Tasks store makes, behind the store's port. `moduo-tasks-store` holds the device copy and names
//! the server only as a trait (`TasksServer`); this crate answers it with the signed-in client
//! (`SupabaseTasks`). A later backend is a sibling crate implementing the same trait.
//!
//! The op calls (NB-2) and Realtime (NB-3) still live in the store until their blocks move them.

pub mod reads;
mod server;

pub use server::{server_error, SupabaseTasks};
