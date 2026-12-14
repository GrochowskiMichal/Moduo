//! The List's intents and callback types, apart from the List host to keep it under 32 KB.

use std::rc::Rc;

use moduo_ui::gpui::{App, Window};

/// A write the list asks its owner for (NT-17).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ListIntent {
    /// Complete an open task, reopen a done one.
    ToggleDone(String),
    /// The title edited in place, trimmed and changed.
    Rename {
        id: String,
        title: String,
    },
    Delete(String),
}

/// Where the list reports intents (the owner runs the commands).
pub type OnIntent = Rc<dyn Fn(ListIntent, &mut Window, &mut App)>;

/// A fold the person chose: the group key and whether it is folded (the owner keeps it).
pub type OnFold = Rc<dyn Fn(String, bool, &mut Window, &mut App)>;

/// Where a Display choice is reported, to be kept for its place.
pub type OnDisplay =
    Rc<dyn Fn(String, moduo_tasks_core::display::TasksDisplay, &mut Window, &mut App)>;

/// Where a search is asked of the server.
pub type OnServerSearch = Rc<dyn Fn(String, &mut Window, &mut App)>;

/// A cursor gesture, reported to the owner: the task to select, or none (Esc).
pub type OnCursor = Rc<dyn Fn(Option<String>, &mut Window, &mut App)>;
