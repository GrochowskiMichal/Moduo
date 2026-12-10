//! One menu row (`DropdownMenuItem` and its kin): its indicator, icon, words, shortcut and
//! submenu arrow, and what pressing and hovering it do.

use std::rc::Rc;

use moduo_tokens::Token;
use rune::{El, Tx};

use super::menu::{pick, Kind, MenuItem, MenuLens, MenuModel};
use crate::icon::{icon, IconName, IconSize};
use crate::space::sp;
use crate::text::{self, Family, TextRole};
use crate::theme;

/// What every row of one level shares.
pub(crate) struct RowCx<S> {
    pub(crate) model: Rc<MenuModel<S>>,
    pub(crate) lens: MenuLens<S>,
    pub(crate) depth: usize,
    /// Drawn as a select's list (the check on the right).
    pub(crate) select: bool,
}

fn indicator<S>(item: &MenuItem<S>, select: bool, ink: rune::Color) -> Option<El> {
    match item.kind {
        Kind::Radio(true) if select => Some(icon(IconName::Check, IconSize::Sm, ink)),
        Kind::Checkbox(true) => Some(icon(IconName::Check, IconSize::Sm, ink)),
        // Radix's `CircleIcon size-2 fill-current`: a filled dot.
        Kind::Radio(true) => Some(
            rune::el()
                .w(sp(2.))
                .h(sp(2.))
                .radius(theme::px(Token::RadiusFull))
                .fill(ink),
        ),
        _ => None,
    }
}

/// One row of a level: `(highlighted, its submenu open)`.
pub(crate) fn row<S: 'static>(
    cx: &RowCx<S>,
    ix: usize,
    item: &MenuItem<S>,
    (highlighted, open_sub): (bool, bool),
) -> El {
    match item.kind {
        Kind::Separator => {
            return rune::el()
                .h(sp(0.25))
                .mx(-sp(1.))
                .my(sp(1.))
                .fill(theme::c(Token::Border));
        }
        Kind::Label => {
            return rune::row()
                .px(sp(2.))
                .py(sp(1.5))
                .child(text::role_text(TextRole::Eyebrow, item.label.clone()));
        }
        _ => {}
    }
    let c = theme::c;
    let lit = highlighted || open_sub;
    let (fg, bg) = match (item.destructive, lit) {
        // A destructive word sits on its own wash: the text step that holds 4.5:1 there
        // (`text-danger-text`, themes call 18).
        (true, true) => (
            c(Token::DangerText),
            Some(theme::c_alpha(Token::Destructive, 10.0)),
        ),
        (true, false) => (c(Token::DangerText), None),
        (false, true) => (c(Token::Foreground), Some(c(Token::StateActive))),
        (false, false) => (c(Token::PopoverForeground), None),
    };
    let muted = if item.destructive {
        c(Token::DangerText)
    } else {
        c(Token::MutedForeground)
    };
    let checkable = matches!(item.kind, Kind::Checkbox(_) | Kind::Radio(_));
    let role = match item.kind {
        Kind::Checkbox(_) => "menuitemcheckbox",
        Kind::Radio(_) => "menuitemradio",
        _ => "menuitem",
    };
    let style = text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular);
    let mut el = rune::row()
        .key(item.id.clone())
        .role(role)
        .label(item.label.clone())
        .focus_selected(highlighted)
        .center_y()
        .gap(sp(2.))
        .px(sp(2.))
        .py(sp(1.5))
        .radius(theme::px(Token::RadiusSm));
    if let Some(bg) = bg {
        el = el.fill(bg);
    }
    if checkable {
        let on = matches!(item.kind, Kind::Checkbox(true) | Kind::Radio(true));
        el = el.checked(on);
        el = if cx.select {
            el.pr(sp(8.))
        } else {
            el.pl(sp(8.))
        };
        let side = if cx.select {
            (None, Some(sp(2.)))
        } else {
            (Some(sp(2.)), None)
        };
        el = el.child(
            rune::row()
                .pin(side.0, Some(0.0), side.1, Some(0.0))
                .w(sp(3.5))
                .center()
                .children(indicator(item, cx.select, fg)),
        );
    }
    if let Some(lead) = &item.lead {
        el = el.child(lead());
    }
    if let Some(i) = item.icon {
        el = el.child(icon(i, IconSize::Sm, muted));
    }
    // The label keeps its intrinsic width (a `grow(1.0)` row has a zero flex-basis and would
    // leave the menu at its minimum, cutting the shortcut column off); a spacer takes the slack.
    el = el
        .child(
            rune::row()
                .shrink()
                .min_w(0.0)
                .child(rune::text(item.label.clone()).font(style).color(fg)),
        )
        .child(rune::el().grow(1.0));
    if let Some(keys) = &item.shortcut {
        el = el.child(
            rune::row().pl(sp(4.)).child(
                rune::text(keys.clone())
                    .font(text::font(
                        Family::Mono,
                        Token::TextXs,
                        Token::FontWeightRegular,
                    ))
                    .color(c(Token::MutedForeground)),
            ),
        );
    }
    let is_sub = item.is_submenu();
    if is_sub {
        el = el
            .expanded(open_sub)
            .child(icon(IconName::ChevronRight, IconSize::Sm, muted));
    }
    if item.disabled {
        return el.opacity(0.5).disabled(true);
    }
    let lens = cx.lens;
    let depth = cx.depth;
    let model = cx.model.clone();
    el.on_hover_change(move |s: &mut S, on: bool, _: &mut Tx| {
        if on {
            lens(s).hover(depth, ix, is_sub);
        }
    })
    .on_press_tx(move |s: &mut S, tx: &mut Tx| pick(s, lens, &model, depth, ix, tx))
}
