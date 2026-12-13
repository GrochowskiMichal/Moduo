//! Every integration test of `app` in one binary: one link instead of one per file.

mod support;

mod account_gone_stops;
mod agent_login;
mod bridge;
mod build_info;
mod chrome;
mod hotkeys;
mod instance;
mod live;
mod location;
mod min_build;
mod offline;
mod panels;
mod prefs;
mod prefs_sync;
mod sign_in;
mod sign_out;
mod tasks_host;
mod tls;
mod updates;
mod window;
mod window_title;
mod workspace;
mod workspace_legacy;
