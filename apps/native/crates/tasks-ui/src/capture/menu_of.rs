//! A Tasks menu ([`Choices`]) drawn as `moduo_ui`'s `MenuModel`: each row's pick runs on the Tasks
//! state through the host (`on::<S>`), so a pick that writes goes out as an intent and one that
//! changes the views' state (a draft's pill) changes it. Used by Focus's ⋯ and quick add's pills.
//! Not drawn: a row's status glyph (`Choice::glyph`) and the select-list look (`Choices::select`,
//! crate-private in `moduo_ui`).

use moduo_ui::primitives::{MenuItem, MenuModel};
use moduo_ui::sp;

use crate::choices::{Choice, ChoiceKind, Choices};
use crate::host::{on, TasksHost};

fn item<S: TasksHost>(c: Choice) -> MenuItem<S> {
    let mut m = match c.kind {
        ChoiceKind::Action => MenuItem::action(c.id, c.label),
        ChoiceKind::Checkbox(on) => MenuItem::checkbox(c.id, c.label, on),
        ChoiceKind::Radio(on) => MenuItem::radio(c.id, c.label, on),
        ChoiceKind::Label => MenuItem::label(c.label),
        ChoiceKind::Separator => MenuItem::separator(),
        ChoiceKind::Submenu(sub) => {
            MenuItem::submenu(c.id, c.label, sub.into_iter().map(item::<S>).collect())
        }
    };
    if let Some(i) = c.icon {
        m = m.icon(i);
    }
    if let Some(k) = c.shortcut {
        m = m.shortcut(k);
    }
    if c.destructive {
        m = m.destructive();
    }
    if c.keep_open {
        m = m.keep_open();
    }
    if c.after_close {
        m = m.after_close();
    }
    m = m.disabled(c.disabled);
    if let Some(pick) = c.pick {
        m = m.on_select(on::<S>(move |t| pick.run(t)));
    }
    m
}

/// The menu a [`Choices`] describes.
pub fn menu_of<S: TasksHost>(c: Choices) -> MenuModel<S> {
    let width = c.width_steps;
    let mut m = MenuModel::new(c.items.into_iter().map(item::<S>).collect());
    if let Some(w) = width {
        m = m.width(sp(w));
    }
    m
}
