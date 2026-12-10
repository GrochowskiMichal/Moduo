//! Command (NF-16): the list inline and in a dialog, with groups, shortcuts and the empty state.

use moduo_ui::primitives::{
    Button, ButtonVariant, Command, CommandEntry, CommandState, Overlays, Toast,
};
use moduo_ui::rune::{col, El};

use crate::parts::{block, framed, line, rail};
use crate::Gallery;
use moduo_ui::IconName;

#[derive(Default)]
pub struct State {
    pub inline: CommandState,
    pub palette: CommandState,
    pub open: bool,
}

/// The palette open.
pub fn scene_dialog(s: &mut Gallery) {
    s.show("command");
    s.command.open = true;
}

fn ran(label: &'static str) -> impl Fn(&mut Gallery) + 'static {
    move |s: &mut Gallery| {
        s.toasts.show(Toast::new(format!("Ran: {label}")));
    }
}

fn entries() -> Vec<CommandEntry<Gallery>> {
    vec![
        CommandEntry::new("g-c-new", "New task")
            .group("Tasks")
            .icon(IconName::Plus)
            .shortcut("N")
            .on_run(ran("New task")),
        CommandEntry::new("g-c-today", "Go to Today")
            .group("Tasks")
            .shortcut("G T")
            .on_run(ran("Go to Today")),
        CommandEntry::new("g-c-search", "Search tasks")
            .group("Tasks")
            .icon(IconName::Search)
            .keywords(["find"])
            .on_run(ran("Search tasks")),
        CommandEntry::new("g-c-archive", "Archive project")
            .group("Projects")
            .keywords(["store"])
            .on_run(ran("Archive project")),
        CommandEntry::new("g-c-off", "Delete workspace")
            .group("Projects")
            .disabled(true),
    ]
}

pub fn view(s: &Gallery, overlays: &mut Overlays) -> El {
    if s.command.open {
        Command::new("g-palette", &s.command.palette, |s: &mut Gallery| {
            &mut s.command.palette
        })
        .entries(entries())
        .autofocus()
        .dialog(overlays, |s: &mut Gallery| {
            s.command.open = false;
            s.command.palette.reset();
        });
    }
    let inline = Command::new("g-cmd", &s.command.inline, |s: &mut Gallery| {
        &mut s.command.inline
    })
    .entries(entries())
    .empty_text("No results.")
    .build();
    col()
        .child(block(
            "Command in a dialog (type, ↑ ↓ wrap, Enter, Esc)",
            line().child(
                Button::new("Open the palette")
                    .key("g-open-cmd")
                    .variant(ButtonVariant::Outline)
                    .on_press(|s: &mut Gallery| s.command.open = true)
                    .build(),
            ),
        ))
        .child(block(
            "Command inline (try \"store\", \"zz\")",
            col().w(rail()).child(framed(inline)),
        ))
}
