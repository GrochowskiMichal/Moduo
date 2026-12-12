//! The shared drag looks (`drag-visuals.tsx`): where a drop goes (`InsertionLine`), "becomes a
//! subtask" (`NestPreview`), what follows the pointer (`DragOverlaySurface`) and where a sorted
//! list would have put it (`SortedNote`). Looks only: the Tasks list and board run the drag (Rune's
//! `on_drag`, drop targets) and place these from its state. The source row dims with
//! [`super::list::DRAG_SOURCE_OPACITY`] (`Row::dragging`), the hovered row takes the drop-target
//! surface (`Row::drop_target`).

use moduo_tokens::Token;
use rune::{el, row, text, El};

use crate::icon::{icon_in, IconName, IconSize};
use crate::space::sp;
use crate::text::{self as type_, Family};
use crate::{style, theme};

/// Which edge of a row a drag mark sits on.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum InsertionEdge {
    #[default]
    Top,
    Bottom,
}

/// "It goes here": a 2px accent line with a ring dot at its start, on a row's edge from `indent`.
/// Place it as a child of the row (it is out of flow); keyed `id`.
pub fn insertion_line(id: impl Into<String>, edge: InsertionEdge, indent: f32) -> El {
    let accent = theme::c(Token::Primary);
    let thick = sp(0.5);
    let (top, bottom) = match edge {
        InsertionEdge::Top => (Some(-thick / 2.0), None),
        InsertionEdge::Bottom => (None, Some(-thick / 2.0)),
    };
    el().key(id.into())
        .pin(Some(indent), top, Some(sp(2.0)), bottom)
        .h(thick)
        .radius(thick)
        .fill(accent)
        .child(
            el().absolute(-sp(1.5), -sp(0.75))
                .size(sp(2.0), sp(2.0))
                .radius(sp(1.0))
                .border(sp(0.5), accent)
                .fill(theme::c(Token::Background)),
        )
}

/// "Becomes a subtask of the row above": an indented ghost row with a dashed accent outline.
/// Keyed `id`; `hint` defaults to "Make subtask".
pub fn nest_preview(
    id: impl Into<String>,
    indent: f32,
    label: impl Into<String>,
    hint: Option<&str>,
) -> El {
    let small = |s: &str, size: Token| {
        type_::styled(
            s,
            type_::font(Family::Sans, size, Token::FontWeightRegular),
            Token::MutedForeground,
        )
    };
    row()
        .key(id.into())
        .ml(indent)
        .h(theme::px(Token::RowH))
        .items_center()
        .gap(sp(2.5))
        .px(sp(2.5))
        .radius(theme::px(Token::RadiusMd))
        .border(1.0, theme::c_alpha(Token::Primary, 60.0))
        .border_dash(sp(1.0), sp(1.0))
        .child(icon_in(
            IconName::CornerDownRight,
            IconSize::Xs,
            Token::MutedForeground,
        ))
        .child(small(&label.into(), Token::TextSm).grow(1.0).truncate())
        .child(small(hint.unwrap_or("Make subtask"), Token::TextXs))
}

/// What follows the pointer: the item's content on the popover surface, with a count badge
/// (`<id>-count`) from 2.
pub fn drag_overlay_surface(id: impl Into<String>, count: usize, content: El) -> El {
    let id = id.into();
    let badge = (count > 1).then(|| {
        row()
            .key(format!("{id}-count"))
            .pin(None, Some(-sp(2.0)), Some(-sp(2.0)), None)
            .h(sp(4.0))
            .min_w(sp(4.0))
            .px(sp(1.0))
            .items_center()
            .justify_center()
            .radius(sp(2.0))
            .fill(theme::c(Token::Foreground))
            .child(
                text(count.to_string())
                    .font(type_::font(
                        Family::Sans,
                        Token::Text2xs,
                        Token::FontWeightSemibold,
                    ))
                    .color(theme::c(Token::Background)),
            )
    });
    let surface = row()
        .key(id)
        .items_center()
        .gap(sp(2.5))
        .min_h(theme::px(Token::RowH))
        .px(sp(2.5))
        .radius(theme::px(Token::RadiusMd))
        .border(1.0, theme::c(Token::Hairline))
        .fill(theme::c(Token::Popover))
        .child(content)
        .children(badge);
    style::with_shadow(surface, Token::ShadowLg)
}

/// Where a sorted list would have drawn the line: a quiet note centred on that edge, at the row's
/// end. A child of the row (out of flow), keyed `id`.
pub fn sorted_note(id: impl Into<String>, edge: InsertionEdge, note: impl Into<String>) -> El {
    let half = sp(2.5);
    let (top, bottom) = match edge {
        InsertionEdge::Top => (Some(-half), None),
        InsertionEdge::Bottom => (None, Some(-half)),
    };
    let note = row()
        .key(id.into())
        .pin(None, top, Some(sp(2.0)), bottom)
        .px(sp(2.0))
        .py(sp(0.5))
        .radius(theme::px(Token::RadiusMd))
        .border(1.0, theme::c(Token::Hairline))
        .fill(theme::c(Token::Popover))
        .child(type_::styled(
            note,
            type_::font(Family::Sans, Token::TextXs, Token::FontWeightRegular),
            Token::MutedForeground,
        ));
    style::with_shadow(note, Token::ShadowSm)
}
