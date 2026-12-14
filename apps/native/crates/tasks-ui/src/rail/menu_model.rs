//! [`Choices`] (menus as data) drawn as `moduo_ui`'s [`MenuModel`]: each row's [`Pick`] runs on
//! the Tasks state through the host ([`on`]/[`on_tx`]), so a focus request a pick makes (a rename
//! field, a name field) lands with the menu's `Tx`.
//!
//! Every Tasks surface that draws a menu goes through [`menu_model`]; it lives with the rail
//! because the rail drew the first one.

use moduo_ui::primitives::{MenuItem, MenuModel, StatusGlyph, StatusIcon};
use moduo_ui::rune::Tx;
use moduo_ui::space::sp;

use crate::choices::{Choice, ChoiceKind, Choices};
use crate::facts::Glyph;
use crate::host::{on_tx, TasksHost};

/// The status glyph a menu row leads with.
pub fn status_glyph(g: Glyph) -> StatusGlyph {
    match g {
        Glyph::Backlog => StatusGlyph::Backlog,
        Glyph::Todo => StatusGlyph::Todo,
        Glyph::InProgress => StatusGlyph::InProgress,
        Glyph::Done => StatusGlyph::Done,
        Glyph::WontDo => StatusGlyph::WontDo,
    }
}

fn item<S: TasksHost>(c: &Choice) -> MenuItem<S> {
    let mut m = match &c.kind {
        ChoiceKind::Action => MenuItem::action(c.id.clone(), c.label.clone()),
        ChoiceKind::Checkbox(on) => MenuItem::checkbox(c.id.clone(), c.label.clone(), *on),
        ChoiceKind::Radio(on) => MenuItem::radio(c.id.clone(), c.label.clone(), *on),
        ChoiceKind::Label => MenuItem::label(c.label.clone()),
        ChoiceKind::Separator => MenuItem::separator(),
        ChoiceKind::Submenu(sub) => MenuItem::submenu(
            c.id.clone(),
            c.label.clone(),
            sub.iter().map(item).collect(),
        ),
    };
    if let Some(icon) = c.icon {
        m = m.icon(icon);
    }
    if let Some(g) = c.glyph {
        m = m.leading(move || StatusIcon::new(status_glyph(g)).build());
    }
    if let Some(k) = &c.shortcut {
        m = m.shortcut(k.clone());
    }
    if c.destructive {
        m = m.destructive();
    }
    if c.disabled {
        m = m.disabled(true);
    }
    if c.keep_open {
        m = m.keep_open();
    }
    if c.after_close {
        m = m.after_close();
    }
    if let Some(pick) = c.pick.clone() {
        let run = on_tx::<S>(move |t| pick.run(t));
        m = m.on_select_tx(move |s: &mut S, tx: &mut Tx| run(s, tx));
    }
    m
}

/// A menu's rows as a [`MenuModel`] (its width in 4px steps, when the menu fixes one).
pub fn menu_model<S: TasksHost>(c: &Choices) -> MenuModel<S> {
    let model = MenuModel::new(c.items.iter().map(item).collect());
    match c.width_steps {
        Some(steps) => model.width(sp(steps)),
        None => model,
    }
}
