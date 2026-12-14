//! Menus (NF-12): one model drawn as a dropdown and as a context menu, a long menu that scrolls.

use moduo_ui::primitives::{
    context_menu, dropdown, Button, ButtonVariant, MenuItem, MenuModel, MenuState, Overlays,
};
use moduo_ui::rune::{col, el, El};
use moduo_ui::{theme, IconName, Token};

use crate::parts::{block, line, muted, rail};
use crate::Gallery;

#[derive(Default)]
pub struct State {
    pub task: MenuState,
    pub long: MenuState,
    pub ctx: MenuState,
    pub pinned: bool,
    pub sort: u8,
    pub last: Option<String>,
}

/// The task menu, open.
pub fn scene_open(s: &mut Gallery) {
    s.show("menus");
    s.menus.task.open();
}

fn ran(label: &'static str) -> impl Fn(&mut Gallery) + 'static {
    move |s: &mut Gallery| s.menus.last = Some(label.to_string())
}

fn model(s: &Gallery) -> MenuModel<Gallery> {
    let radio = |id: &'static str, label: &'static str, n: u8| {
        MenuItem::radio(id, label, s.menus.sort == n)
            .on_select(move |s: &mut Gallery| s.menus.sort = n)
    };
    MenuModel::new(vec![
        MenuItem::label("Task"),
        MenuItem::action("g-rename", "Rename")
            .icon(IconName::Pencil)
            .shortcut("⌘R")
            .on_select(ran("Rename")),
        MenuItem::action("g-dup", "Duplicate")
            .icon(IconName::Copy)
            .shortcut("⌘D")
            .on_select(ran("Duplicate")),
        MenuItem::action("g-off", "Archive").disabled(true),
        MenuItem::checkbox("g-pin", "Pinned", s.menus.pinned)
            .keep_open()
            .on_select(|s: &mut Gallery| s.menus.pinned = !s.menus.pinned),
        MenuItem::separator(),
        MenuItem::label("Sort"),
        radio("g-manual", "Manual", 0),
        radio("g-due", "Due date", 1),
        MenuItem::submenu(
            "g-move",
            "Move to",
            vec![
                MenuItem::action("g-inbox", "Inbox").on_select(ran("Move to Inbox")),
                MenuItem::action("g-later", "Later").on_select(ran("Move to Later")),
                MenuItem::submenu(
                    "g-project",
                    "Project",
                    vec![
                        MenuItem::action("g-alpha", "Alpha").on_select(ran("Move to Alpha")),
                        MenuItem::action("g-beta", "Beta").on_select(ran("Move to Beta")),
                    ],
                ),
            ],
        ),
        MenuItem::separator(),
        MenuItem::action("g-delete", "Delete")
            .icon(IconName::Trash2)
            .destructive()
            .on_select(ran("Delete")),
    ])
}

pub fn view(s: &Gallery, overlays: &mut Overlays) -> El {
    let task = dropdown(
        "g-menu",
        Button::new("Task actions")
            .key("g-menu-btn")
            .variant(ButtonVariant::Outline)
            .trailing(IconName::ChevronDown)
            .build(),
        model(s),
        &s.menus.task,
        |s: &mut Gallery| &mut s.menus.task,
    )
    .build(overlays);
    let long = dropdown(
        "g-long",
        Button::new("60 projects")
            .key("g-long-btn")
            .variant(ButtonVariant::Outline)
            .build(),
        MenuModel::new(
            (0..60)
                .map(|i| MenuItem::action(format!("g-p{i}"), format!("Project {i}")))
                .collect(),
        ),
        &s.menus.long,
        |s: &mut Gallery| &mut s.menus.long,
    )
    .build(overlays);
    let area = el()
        .key("g-area")
        .h(rail())
        .w(rail())
        .center()
        .radius(theme::px(Token::RadiusMd))
        .border(1.0, theme::c(Token::Hairline))
        .child(muted("Right-press here"));
    let ctx = context_menu("g-ctx", area, model(s), &s.menus.ctx, |s: &mut Gallery| {
        &mut s.menus.ctx
    })
    .build(overlays);
    let last = muted(match &s.menus.last {
        Some(l) => format!("Last picked: {l}"),
        None => "Nothing picked yet".to_string(),
    });
    col()
        .child(block(
            "DropdownMenu (arrows, typing, → submenu, Esc)",
            line().child(task).child(long).child(last),
        ))
        .child(block(
            "ContextMenu (right-press the area)",
            line().child(ctx),
        ))
}
