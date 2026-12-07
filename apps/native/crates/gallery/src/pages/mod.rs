//! The sections, in the order the sidebar lists them, and the named scenes headless runs open.

pub mod command;
pub mod controls;
pub mod dates;
pub mod fields;
pub mod filters;
pub mod floating;
pub mod lists;
pub mod menus;
pub mod modals;
pub mod nav;
pub mod panels;
pub mod people;
pub mod statics;
pub mod tasks;
pub mod text_sheet;
pub mod toasts;
pub mod tokens;
pub mod toolbar;
pub mod virtual_list;

use crate::{Gallery, Page};

/// Every section. The id is its scene name.
pub const PAGES: &[Page] = &[
    Page {
        id: "tokens",
        name: "Tokens",
        view: tokens::view,
    },
    Page {
        id: "static",
        name: "Static",
        view: statics::view,
    },
    Page {
        id: "controls",
        name: "Buttons and toggles",
        view: controls::view,
    },
    Page {
        id: "fields",
        name: "Text fields",
        view: fields::view,
    },
    Page {
        id: "floating",
        name: "Floating",
        view: floating::view,
    },
    Page {
        id: "menus",
        name: "Menus",
        view: menus::view,
    },
    Page {
        id: "virtual",
        name: "Virtual",
        view: virtual_list::view,
    },
    Page {
        id: "panels",
        name: "Panels",
        view: panels::view,
    },
    Page {
        id: "filters",
        name: "Filters",
        view: filters::view,
    },
    Page {
        id: "dates",
        name: "Dates",
        view: dates::view,
    },
    Page {
        id: "nav",
        name: "Nav",
        view: nav::view,
    },
    Page {
        id: "people",
        name: "People",
        view: people::view,
    },
    Page {
        id: "lists",
        name: "Lists",
        view: lists::view,
    },
    Page {
        id: "command",
        name: "Command",
        view: command::view,
    },
    Page {
        id: "toasts",
        name: "Toasts",
        view: toasts::view,
    },
    Page {
        id: "modals",
        name: "Modals",
        view: modals::view,
    },
    Page {
        id: "toolbar",
        name: "Toolbar",
        view: toolbar::view,
    },
    Page {
        id: "tasks",
        name: "Tasks glyphs",
        view: tasks::view,
    },
    Page {
        id: "text-sheet",
        name: "Text sheet",
        view: text_sheet::view,
    },
];

type Scene = (&'static str, fn(&mut Gallery));

/// One scene per section (its id), then open states and densities for snapshots. Light is
/// `--theme light`: the theme axis starts at "system".
pub const SCENES: &[Scene] = &[
    ("tokens", |s| s.show("tokens")),
    ("static", |s| s.show("static")),
    ("controls", |s| s.show("controls")),
    ("fields", |s| s.show("fields")),
    ("floating", |s| s.show("floating")),
    ("menus", |s| s.show("menus")),
    ("virtual", |s| s.show("virtual")),
    ("panels", |s| s.show("panels")),
    ("filters", |s| s.show("filters")),
    ("dates", |s| s.show("dates")),
    ("nav", |s| s.show("nav")),
    ("people", |s| s.show("people")),
    ("lists", |s| s.show("lists")),
    ("command", |s| s.show("command")),
    ("toasts", |s| s.show("toasts")),
    ("modals", |s| s.show("modals")),
    ("toolbar", |s| s.show("toolbar")),
    ("tasks", |s| s.show("tasks")),
    ("text-sheet", |s| s.show("text-sheet")),
    // Open states.
    ("floating-popover", floating::scene_open),
    ("menus-open", menus::scene_open),
    ("modals-dialog", modals::scene_dialog),
    ("modals-alert", modals::scene_alert),
    ("modals-sheet", modals::scene_sheet),
    ("toasts-shown", toasts::scene_shown),
    ("command-dialog", command::scene_dialog),
    ("filters-menu", filters::scene_menu),
    ("toolbar-select", toolbar::scene_select),
    ("people-picker", people::scene_picker),
    // Densities.
    ("controls-compact", |s| dense(s, "controls", "compact")),
    ("controls-dense", |s| dense(s, "controls", "dense")),
    ("static-dense", |s| dense(s, "static", "dense")),
    ("lists-compact", |s| dense(s, "lists", "compact")),
    ("lists-dense", |s| dense(s, "lists", "dense")),
    ("tasks-dense", |s| dense(s, "tasks", "dense")),
    ("toolbar-dense", |s| dense(s, "toolbar", "dense")),
];

fn dense(s: &mut Gallery, page: &str, density: &str) {
    s.show(page);
    s.appearance = s.appearance.clone().with("density", density);
}
