//! The Tasks views, drawn with `moduo-ui` from the store's snapshot.
//!
//! The trap this crate exists for: rows take facts and ids, never the store or the project list
//! (`.claude/rules/ui-react.md`, "Long lists"), and GPUI redraws a whole entity on `notify`, so
//! rows and cells are plain elements built from facts kept per task.

pub mod agent_session;
pub mod board;
pub mod capture;
pub mod columns;
pub mod date_pickers;
pub mod detail;
pub mod detail_attachments;
pub mod detail_bulk;
pub mod detail_description;
pub mod detail_header;
pub mod detail_subtasks;
pub mod drift_triage;
pub mod edit;
pub mod export_menu;
pub mod facts;
pub mod feed;
mod focus_card;
pub mod focus_hand_off;
pub mod focus_view;
pub mod full_page;
pub mod import_dialog;
mod import_preview;
pub mod keys;
pub mod layout;
pub mod list;
pub mod pickers;
pub mod project_confirms;
pub mod project_panel;
pub mod quick_add;
pub mod rail;
pub mod rail_view;
pub mod relations;
pub mod repeat_editor;
pub mod rich_text;
pub mod row;
mod row_extras;
mod row_menu;
pub mod saved_views;
pub mod states;
pub mod statuses_dialog;
pub mod template_dialogs;
pub mod template_editor;
pub mod templates_view;
pub mod time_view;
pub mod timeline_drag;
mod timeline_header;
pub mod timeline_keys;
mod timeline_track;
pub mod timeline_view;
pub mod trash_view;
pub mod welcome;
pub mod words;
