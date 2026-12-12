//! The feed: All · Comments, the trail's lines and folds, the comment cards with their reactions
//! and my comments' ⋯ (old `feed.rs` `feed_view`, `comment_body`, `reactions_row`).

use moduo_ui::icon::{icon_in, IconSize};
use moduo_ui::primitives::{
    chip_surface, feed_card, feed_item, AssigneeAvatar, AssigneeSize, ChipShape, ChipSize, Inline,
    InlineText, Overlays, SegmentedControl, SegmentedSize,
};
use moduo_ui::rune::{self, El};
use moduo_ui::text::{font, Family};
use moduo_ui::{sp, theme, IconName, Token};

use super::draw_menu::detail_menu;
use super::feed::{BodyPiece, CommentCard, FeedLine, ReactionChip};
use super::DetailMenu;
use crate::host::{on, TasksHost};
use crate::ui::TasksUi;

fn body_el(c: &CommentCard) -> El {
    let style = font(Family::Sans, Token::TextSm, Token::FontWeightRegular);
    let lh = style.size * theme::number(Token::LeadingRelaxed);
    let el = if c.pieces.iter().all(|p| matches!(p, BodyPiece::Text(_))) {
        rune::col().children(c.body.split('\n').map(|l| {
            rune::text(l.to_string())
                .font(style.lh(lh))
                .color(theme::c(Token::Foreground))
                .wrap()
        }))
    } else {
        let run = c
            .pieces
            .iter()
            .map(|p| match p {
                BodyPiece::Text(t) => Inline::text(t.clone()),
                BodyPiece::Chip(title) => Inline::chip(IconName::Circle, title.clone()),
                BodyPiece::Private => Inline::quiet_chip(IconName::Lock, "Private item"),
            })
            .collect();
        rune::col().child(InlineText::new(run).font(style.lh(lh)).build())
    };
    el.key(format!("comment-{}", c.id)).label(c.body.clone())
}

fn reaction_el(r: &ReactionChip) -> El {
    let weight = if r.mine {
        Token::FontWeightMedium
    } else {
        Token::FontWeightRegular
    };
    let color = if r.mine {
        Token::Foreground
    } else {
        Token::MutedForeground
    };
    let el = rune::row()
        .key(r.id.clone())
        .label(r.label.clone())
        .items_center()
        // `gap-1` past the emoji's own box, which the browser draws 4 pt wider than its glyph.
        .gap(sp(2.))
        .child(
            rune::text(r.emoji.clone())
                .font(font(
                    Family::Sans,
                    Token::TextBase,
                    Token::FontWeightRegular,
                ))
                .color(theme::c(Token::Foreground)),
        )
        .child(
            rune::text(r.count.to_string())
                .font(font(Family::Sans, Token::TextSm, weight).features("'tnum' 1"))
                .color(theme::c(color)),
        );
    chip_surface(el, ChipSize::Xs, ChipShape::Full, r.mine)
}

fn comment_el<S: TasksHost>(t: &TasksUi, c: &CommentCard, o: &mut Overlays) -> El {
    let avatar = {
        let a = AssigneeAvatar::new(format!("comment-{}-face", c.id)).size(AssigneeSize::Icon);
        match &c.face {
            Some((uid, name)) => a.person(uid.clone(), name.clone(), None),
            None => a.unknown(),
        }
        .build()
    };
    let footer = (!c.reactions.is_empty()).then(|| {
        rune::row()
            .flex_wrap()
            .items_center()
            .gap(sp(1.))
            .mt(sp(1.5))
            .children(c.reactions.iter().map(reaction_el))
    });
    let card = feed_card(Some(avatar), &c.who, Some(&c.time), body_el(c), footer);
    let mut row = rune::col()
        .key(format!("comment-{}-card", c.id))
        .hover_group()
        .child(card);
    if c.mine {
        let id = format!("comment-{}-menu", c.id);
        let dots = rune::row()
            .key(id.clone())
            .label("Comment actions")
            .w(theme::px(Token::CtrlHSm))
            .h(theme::px(Token::CtrlHSm))
            .items_center()
            .justify_center()
            .radius(theme::px(Token::RadiusMd))
            .group_opacity(0.0, 1.0) // design-literal: hidden until the card is hovered
            .hover_fill(theme::c(Token::StateHover))
            .child(icon_in(
                IconName::Ellipsis,
                IconSize::Sm,
                Token::MutedForeground,
            ));
        let menu = detail_menu::<S>(
            t,
            Some(DetailMenu::Comment(c.id.clone())),
            &format!("comment-{}-dropdown", c.id),
            dots,
            o,
        );
        row = row.child(menu.pin(None, Some(sp(2.)), Some(sp(2.)), None));
    }
    row
}

/// Draws the header with All · Comments and `feed_lines` (old `feed.rs` `feed_view`).
pub fn feed_view<S: TasksHost>(t: &TasksUi, o: &mut Overlays) -> El {
    let d = &t.detail;
    let all = d.feed_all;
    let header = rune::row()
        .key("feed-header")
        .items_center()
        .justify_between()
        .gap(sp(2.))
        .min_h(theme::px(Token::CtrlHSm))
        .child(
            rune::text("Activity")
                .font(font(Family::Sans, Token::TextSm, Token::FontWeightMedium))
                .color(theme::c(Token::Foreground)),
        )
        .child(
            SegmentedControl::new("feed-filter", if all { "all" } else { "comments" })
                .size(SegmentedSize::Xs)
                .item("all", "All")
                .item("comments", "Comments")
                .on_change(|s: &mut S, v: &str| {
                    let all = v == "all";
                    on::<S>(move |t| t.detail.set_feed_all(all))(s)
                })
                .build(),
        );
    let muted = theme::c(Token::MutedForeground);
    let xs = font(Family::Sans, Token::TextXs, Token::FontWeightRegular);
    let mut list = rune::col().key("feed").gap(sp(2.5)).child(header);
    for line in d.feed_lines(&t.ctx) {
        list = list.child(match line {
            FeedLine::Line { id, who, text } => rune::row()
                .key(format!("feed-line-{id}"))
                .label(format!("{who} {text}"))
                .child(feed_item(None, &who, &text, None).grow(1.0)),
            FeedLine::Fold { el_id, id, label } => rune::row()
                .key(el_id)
                .label(label.clone())
                .child(rune::text(label).font(xs).color(muted))
                .on_press(on::<S>(move |t| t.detail.open_fold(&id))),
            FeedLine::Comment(c) => comment_el::<S>(t, &c, o),
        });
    }
    if let Some(words) = d.feed_empty_words(&t.ctx) {
        list = list.child(rune::text(words).key("feed-empty").font(xs).color(muted));
    }
    list
}
