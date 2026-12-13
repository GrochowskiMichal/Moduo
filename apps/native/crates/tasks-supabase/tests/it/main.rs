//! Every integration test of `tasks-supabase` in one binary: one link instead of one per file.

mod support;
// The store's fake server and helpers (one copy): the live cases drive a real store with it.
#[path = "../../../tasks-store/tests/it/support/mod.rs"]
mod store_support;

mod focus_run_wire;
mod live;
mod live_pump;
mod ops;
mod reads;
mod server;
mod structure;
mod time;
