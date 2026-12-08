//! One menu row (`DropdownMenuItem` and its kin): its indicator, icon, words, shortcut and
//! submenu arrow, and what pressing and hovering it do.

#[allow(unused_imports)]
use super::*;

fn indicator(item: &MenuItem, select: bool, dot: gpui_kit::Hsla) -> Option<AnyElement> {
    match item.kind {
        Kind::Radio(true) if select => Some(
            Icon::new(IconName::Check)
                .size(IconSize::Sm)
                .into_any_element(),
        ),
        Kind::Checkbox(true) => Some(
            Icon::new(IconName::Check)
                .size(IconSize::Sm)
                .into_any_element(),
        ),
        // Radix's `CircleIcon size-2 fill-current`: a filled dot.
        Kind::Radio(true) => Some(div().size(sp(2.)).rounded_full().bg(dot).into_any_element()),
        _ => None,
    }
}

pub(super) fn row(
    state: &Entity<MenuState>,
    depth: usize,
    ix: usize,
    item: &MenuItem,
    (highlighted, open_sub): (bool, bool),
    // Drawn as a select's list, and the row's height.
    (select, height): (bool, Pixels),
    cx: &mut App,
) -> AnyElement {
    match item.kind {
        Kind::Separator => {
            return div()
                .flex_none()
                .h(sp(0.25))
                .mx(-sp(1.))
                .my(sp(1.))
                .bg(theme::color(cx, Token::Border))
                .into_any_element();
        }
        Kind::Label => {
            return div()
                .px(sp(2.))
                .py(sp(1.5))
                .child(super::super::Eyebrow::new(item.label.clone()))
                .into_any_element();
        }
        _ => {}
    }
    let c = |t: Token| theme::color(cx, t);
    let lit = highlighted || open_sub;
    let (fg, bg) = match (item.destructive, lit) {
        (true, true) => (
            c(Token::Destructive),
            Some(theme::color_alpha(cx, Token::Destructive, 10.0)),
        ),
        (true, false) => (c(Token::Destructive), None),
        (false, true) => (c(Token::Foreground), Some(c(Token::StateActive))),
        (false, false) => (c(Token::PopoverForeground), None),
    };
    let muted = if item.destructive {
        c(Token::Destructive)
    } else {
        c(Token::MutedForeground)
    };
    let checkable = matches!(item.kind, Kind::Checkbox(_) | Kind::Radio(_));
    let role = match item.kind {
        Kind::Checkbox(_) => Role::MenuItemCheckBox,
        Kind::Radio(_) => Role::MenuItemRadio,
        _ => Role::MenuItem,
    };
    let el = div()
        .id(ElementId::Name(item.id.clone()))
        .test_support()
        .role(role)
        .aria_label(item.label.clone())
        .aria_selected(highlighted)
        .when(checkable, |el| {
            let on = matches!(item.kind, Kind::Checkbox(true) | Kind::Radio(true));
            el.aria_toggled(if on { Toggled::True } else { Toggled::False })
        })
        .when(matches!(item.kind, Kind::Submenu(_)), |el| {
            el.aria_expanded(open_sub)
        })
        .relative()
        .flex()
        .flex_none()
        .items_center()
        .gap(sp(2.))
        .px(sp(2.))
        .py(sp(1.5))
        // `py-1.5` round one `text-sm` line, its edges where Chromium paints them (`row_heights`).
        // A lead too: GPUI sets the line a whole 19 px, which would grow the item past it; a lead
        // taller than the line (an avatar) stays centred over the padding.
        .h(height)
        .when(checkable && !select, |el| el.pl(sp(8.)))
        .when(checkable && select, |el| el.pr(sp(8.)))
        .rounded(theme::px(cx, Token::RadiusSm))
        .text_color(fg)
        .when_some(bg, |el, bg| el.bg(bg))
        .when(item.disabled, |el| el.opacity(0.5));
    let el = text::font(
        el,
        Family::Sans,
        Token::TextSm,
        Token::FontWeightRegular,
        cx,
    )
    .when(checkable, |el| {
        el.child(
            div()
                .absolute()
                .when(!select, |el| el.left(sp(2.)))
                .when(select, |el| el.right(sp(2.)))
                .flex()
                .items_center()
                .justify_center()
                .size(sp(3.5))
                .children(indicator(item, select, fg)),
        )
    })
    .children(item.lead.as_ref().map(|f| f(cx)))
    .children(
        item.icon
            .map(|i| Icon::new(i).size(IconSize::Sm).color(muted)),
    )
    .child(
        div()
            .flex_1()
            .flex()
            .child(text::Label::new(item.label.clone())),
    )
    .children(item.shortcut.clone().map(|keys| {
        text::font(
            div().ml_auto().pl(sp(4.)),
            Family::Mono,
            Token::TextXs,
            Token::FontWeightRegular,
            cx,
        )
        .text_color(c(Token::MutedForeground))
        .child(keys)
    }))
    .when(matches!(item.kind, Kind::Submenu(_)), |el| {
        let measure = state.clone();
        let id = item.id.clone();
        el.child(
            div().ml_auto().child(
                Icon::new(IconName::ChevronRight)
                    .size(IconSize::Sm)
                    .color(muted),
            ),
        )
        .child(
            canvas(
                move |bounds, _, cx| {
                    measure.update(cx, |s, _| {
                        s.rows.retain(|(r, _)| *r != id);
                        s.rows.push((id.clone(), bounds));
                    })
                },
                |_, _, _, _| {},
            )
            .absolute()
            .inset_0()
            .size_full(),
        )
    });
    if item.disabled {
        return el.into_any_element();
    }
    let hover = state.clone();
    let press = state.clone();
    let picked = item.clone();
    let is_sub = matches!(item.kind, Kind::Submenu(_));
    el.on_mouse_move(move |_, _, cx| {
        let changed = hover.read(cx).levels.get(depth).copied().flatten() != Some(ix);
        if changed {
            hover.update(cx, |s, cx| {
                s.levels.truncate(depth + 1);
                if let Some(l) = s.levels.get_mut(depth) {
                    *l = Some(ix);
                }
                s.surfaces.truncate(s.levels.len());
                if is_sub {
                    s.levels.push(None);
                }
                cx.notify();
            });
        }
    })
    .on_click(move |_, window, cx| {
        cx.stop_propagation();
        pick(&press, depth, ix, &picked, window, cx);
    })
    .into_any_element()
}
