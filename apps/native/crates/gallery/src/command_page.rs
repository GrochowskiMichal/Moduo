//! Command (NF-16): the list inline and in a dialog, with groups, shortcuts and the empty state.

use moduo_tokens::Token;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Entity, Window};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{
    open_command, toast, Button, ButtonVariant, Command, CommandEntry, Eyebrow, Toast,
};
use moduo_ui::theme;

use crate::Page;

#[derive(Default)]
pub struct CommandPage {
    inline: std::cell::RefCell<Option<Entity<Command>>>,
}

fn entries() -> Vec<CommandEntry> {
    let run = |label: &'static str| {
        move |_: &mut Window, cx: &mut App| {
            toast(cx, Toast::new(format!("Ran: {label}")));
        }
    };
    vec![
        CommandEntry::new("g-c-new", "New task")
            .group("Tasks")
            .icon(IconName::Plus)
            .shortcut("N")
            .on_run(run("New task")),
        CommandEntry::new("g-c-today", "Go to Today")
            .group("Tasks")
            .shortcut("G T")
            .on_run(run("Go to Today")),
        CommandEntry::new("g-c-search", "Search tasks")
            .group("Tasks")
            .icon(IconName::Search)
            .keywords(["find"])
            .on_run(run("Search tasks")),
        CommandEntry::new("g-c-archive", "Archive project")
            .group("Projects")
            .keywords(["store"])
            .on_run(run("Archive project")),
        CommandEntry::new("g-c-off", "Delete workspace")
            .group("Projects")
            .disabled(true),
    ]
}

impl Page for CommandPage {
    fn name(&self) -> &'static str {
        "Command"
    }

    fn render(&self, window: &mut Window, cx: &mut App) -> AnyElement {
        let inline = self
            .inline
            .borrow_mut()
            .get_or_insert_with(|| {
                cx.new(|cx| Command::new("g-cmd", window, cx).entries(entries()))
            })
            .clone();
        let gap = theme::px(cx, Token::PanelGap);
        div()
            .flex()
            .flex_col()
            .gap(gap)
            .child(Eyebrow::new(
                "Command in a dialog (type, ↑ ↓ wrap, Enter, Esc)",
            ))
            .child(
                div().flex().child(
                    Button::new("g-open-cmd", "Open the palette")
                        .variant(ButtonVariant::Outline)
                        .on_click(|window, cx| {
                            open_command(window, cx, entries(), true);
                        }),
                ),
            )
            .child(Eyebrow::new("Command inline (try \"store\", \"zz\")"))
            .child(
                div()
                    .w(theme::px(cx, Token::WidthRail))
                    .border_1()
                    .border_color(theme::color(cx, Token::Border))
                    .rounded(theme::px(cx, Token::RadiusMd))
                    .child(inline),
            )
            .into_any_element()
    }
}
