//! The description, the subtasks and the comment box (old `detail_description.rs`,
//! `detail_subtasks.rs`, `detail_fields.rs` `composer_box`).

use moduo_ui::primitives::{
    AssigneeAvatar, AssigneeSize, CollectionHeader, CompleteToggle, IconButton, IconButtonSize,
    Inline as Run, InlineText, Overlays,
};
use moduo_ui::rune::{self, El};
use moduo_ui::text::{companion_leading, font, Family};
use moduo_ui::{sp, style, theme, IconName, Token};

use super::description::{DescBlock, Kind, Piece, FIELD_KEY};
use super::draw_menu::{detail_menu, TextBox};
use super::feed::COMPOSER_KEY;
use super::rich_text::Inline;
use super::subtasks::FIELD_KEY as SUBTASK_KEY;
use super::DetailMenu;
use crate::host::{on, on_tx, TasksHost};
use crate::ui::TasksUi;

/// The space that pads inline code: a fifth of an em, about React's 4 px `px-1`.
const THIN_SPACE: char = '\u{2009}';

/// Lines a folded description shows (`max-h-[8.5lh]`).
const FOLDED_LINES: f32 = 8.5; // design-literal: React's 8.5lh fold

fn base(size: Token, weight: Token) -> moduo_ui::rune::tok::TextStyle {
    font(Family::Sans, size, weight)
}

fn word(s: &str, weight: Token, color: moduo_ui::rune::Color) -> El {
    rune::text(s.to_string())
        .font(base(Token::TextBase, weight))
        .color(color)
}

/// A block's words: one wrapping run when they are plain words and chips, else a word at a time
/// in a wrapping row so bold, code and links keep their marks.
fn pieces_el(block: &DescBlock, fg: moduo_ui::rune::Color) -> El {
    if !block.pieces.iter().any(|p| matches!(p, Piece::Chip(_))) {
        return marked_run(block, fg);
    }
    let marked = block.pieces.iter().any(|p| {
        matches!(
            p,
            Piece::Inline {
                piece: Inline::Bold(_) | Inline::Code(_) | Inline::Link { .. },
                ..
            }
        )
    });
    if !marked {
        let run = block
            .pieces
            .iter()
            .map(|p| match p {
                Piece::Inline { piece, .. } => Run::text(piece.plain()),
                Piece::Raw(r) => Run::text(r.clone()),
                Piece::Chip(c) => Run::chip(IconName::Circle, c.clone()),
            })
            .collect();
        return InlineText::new(run)
            .font(base(Token::TextBase, Token::FontWeightRegular))
            .build();
    }
    let mut row = rune::row().flex_wrap().items_center().min_w(0.0);
    for p in &block.pieces {
        match p {
            Piece::Inline { piece, id } => {
                let (weight, color, code) = match piece {
                    Inline::Bold(_) => (Token::FontWeightSemibold, fg, false),
                    Inline::Link { .. } => {
                        (Token::FontWeightRegular, theme::c(Token::Primary), false)
                    }
                    Inline::Code(_) => (Token::FontWeightRegular, fg, true),
                    Inline::Text(_) => (Token::FontWeightRegular, fg, false),
                };
                if code {
                    let mut el = rune::row()
                        .px(sp(1.))
                        .radius(theme::px(Token::RadiusSm))
                        .fill(theme::c(Token::Muted))
                        .child(
                            rune::text(piece.plain().to_string())
                                .font(font(Family::Mono, Token::TextSm, Token::FontWeightRegular))
                                .color(fg),
                        );
                    if let Some(id) = id {
                        el = el.key(id.clone()).label(piece.plain().to_string());
                    }
                    row = row.child(el);
                    continue;
                }
                let words: Vec<&str> = piece.plain().split_inclusive(' ').collect();
                let mut group = rune::row().flex_wrap();
                if let Some(id) = id {
                    group = group.key(id.clone()).label(piece.plain().to_string());
                }
                for w in words {
                    group = group.child(word(w, weight, color));
                }
                row = row.child(group);
            }
            Piece::Raw(r) => row = row.child(word(r, Token::FontWeightRegular, fg)),
            Piece::Chip(c) => {
                row = row.child(
                    InlineText::new(vec![Run::chip(IconName::Circle, c.clone())])
                        .font(base(Token::TextBase, Token::FontWeightRegular))
                        .build(),
                )
            }
        }
    }
    row
}

/// A block with marks and no chips as one wrapping run, the marks as spans (bold, a link's
/// underline, inline code's mono face on a muted fill), the way the browser lays out a paragraph.
fn marked_run(block: &DescBlock, fg: moduo_ui::rune::Color) -> El {
    let mut s = String::new();
    let mut spans = Vec::new();
    let code_px = theme::px(Token::TextSm);
    for p in &block.pieces {
        let (piece, raw) = match p {
            Piece::Inline { piece, .. } => (Some(piece), piece.plain().to_string()),
            Piece::Raw(r) => (None, r.clone()),
            Piece::Chip(c) => (None, c.clone()),
        };
        // Inline code's `px-1` takes room in the line: a thin space each side carries it.
        let code = matches!(piece, Some(Inline::Code(_)));
        let fill = theme::c(Token::Muted);
        if code {
            let a = s.len();
            s.push(THIN_SPACE);
            spans.push(rune::Span::new(a, s.len()).bg(fill, sp(0.25)));
        }
        let start = s.len();
        s.push_str(&raw);
        let span = rune::Span::new(start, s.len());
        if code {
            let a = s.len();
            s.push(THIN_SPACE);
            spans.push(rune::Span::new(a, s.len()).bg(fill, sp(0.25)));
        }
        match piece {
            Some(Inline::Bold(_)) => spans.push(span.bold()),
            Some(Inline::Link { .. }) => {
                let primary = theme::c(Token::Primary);
                spans.push(span.color(primary).underline(primary))
            }
            Some(Inline::Code(_)) => spans.push(
                span.mono()
                    .size(code_px)
                    .bg(theme::c(Token::Muted), sp(0.25)),
            ),
            _ => {}
        }
    }
    rune::text(s)
        .font(base(Token::TextBase, Token::FontWeightRegular))
        .color(fg)
        .wrap()
        .spans(spans)
        .min_w(0.0)
}

fn block_el(b: &DescBlock, next: Option<&DescBlock>, fg: moduo_ui::rune::Color) -> El {
    let subtle = theme::c(Token::SubtleForeground);
    let mut el = match &b.kind {
        Kind::Para => rune::col().child(pieces_el(b, fg)),
        Kind::Item { marker, nested } => {
            let numbered = marker != "•";
            let gutter = if numbered {
                rune::row().w(sp(5.)).pr(sp(1.25)).justify_end().child(word(
                    marker,
                    Token::FontWeightRegular,
                    subtle,
                ))
            } else {
                let lh = theme::px(Token::TextBase)
                    * companion_leading(Token::TextBase, &theme::tokens());
                // `left: 0.1875rem; top: 0.7em`: the dot hangs below the line's middle.
                let top = theme::px(Token::TextBase) * 0.7; // design-literal: the dot's 0.7em top
                rune::row()
                    .w(sp(3.5))
                    .h(lh)
                    .pl(sp(0.75))
                    .pt(top)
                    .items_start()
                    .child(rune::el().w(sp(1.)).h(sp(1.)).radius(sp(0.5)).fill(subtle))
            };
            let mut r = rune::row()
                .items_start()
                .child(gutter)
                .child(pieces_el(b, fg).grow(1.0).shrink().min_w(0.0));
            if *nested {
                r = r.ml(sp(3.5));
            }
            r
        }
        Kind::Quote => rune::col()
            .border_sides([0.0, 0.0, 0.0, sp(0.5)], theme::c(Token::Border))
            // A border takes no room here, so the padding carries the browser's 2 px edge.
            .pl(sp(3.) + sp(0.5))
            .child(pieces_el(b, theme::c(Token::MutedForeground))),
        Kind::Code => rune::col()
            .w_full()
            .radius(theme::px(Token::RadiusMd))
            .border(1.0, theme::c(Token::Border)) // design-literal: the code block's 1px border
            .fill(theme::c(Token::Card))
            // The 1 px border takes no room here: the padding carries it, as the browser's box does.
            .px(sp(3.) + sp(0.25))
            .py(sp(2.) + sp(0.25))
            .child(
                rune::text(b.code.clone().unwrap_or_default())
                    .font({
                        let t = theme::tokens();
                        let relaxed = t.number(Token::LeadingRelaxed).unwrap_or_default();
                        font(Family::Mono, Token::TextSm, Token::FontWeightRegular)
                            .lh(theme::px(Token::TextSm) * relaxed)
                    })
                    .color(fg)
                    .wrap(),
            ),
    };
    if let Some(id) = &b.id {
        el = el.key(id.clone()).label(b.label.clone());
    }
    // `mb-2 last:mb-0` on a block and on a list; list items `0.125rem` apart.
    // A bulleted list ending on a numbered one (or back) is two lists: the list's own margin.
    let same_list = |a: &Kind, n: &Kind| match (a, n) {
        (
            Kind::Item {
                marker: m,
                nested: an,
            },
            Kind::Item { marker: nm, nested },
        ) => *nested || *an || (m == "•") == (nm == "•"),
        _ => false,
    };
    match next {
        Some(n) if same_list(&b.kind, &n.kind) => el = el.mb(sp(0.5)),
        Some(_) => el = el.mb(sp(2.)),
        None => {}
    }
    el
}

/// Draws `DescFacts` or the source box `desc_editing` (old `detail_description.rs` `description_view`, `blocks_view`).
pub fn description_view<S: TasksHost>(t: &TasksUi, page: bool) -> El {
    if let Some((edit, _)) = &t.detail.desc_editing {
        return TextBox::<S>::new(FIELD_KEY)
            .lines(3, 20)
            .newlines()
            .on_submit(|t| t.detail.finish_description(true, &mut t.out))
            .on_cancel(|t| t.detail.finish_description(false, &mut t.out))
            .on_blur(|t| t.detail.finish_description(true, &mut t.out))
            .build(
                edit,
                |s: &mut S| {
                    &mut s
                        .tasks()
                        .detail
                        .desc_editing
                        .get_or_insert_with(Default::default)
                        .0
                },
                false,
            );
    }
    let Some(f) = t.detail.description(&t.ctx, page) else {
        return rune::el();
    };
    let fg = theme::c_alpha(Token::Foreground, 85.0);
    let mut body = rune::col()
        .key("detail-description")
        .label(f.source.clone())
        .w_full()
        .px(sp(2.))
        .py(sp(1.))
        .radius(theme::px(Token::RadiusMd));
    if f.empty {
        body = body.child(
            word(
                super::description::EMPTY_HINT,
                Token::FontWeightRegular,
                theme::c(Token::MutedForeground),
            )
            .truncate(),
        );
    } else {
        let mut items: Vec<El> = Vec::new();
        for (i, b) in f.blocks.iter().enumerate() {
            items.push(block_el(b, f.blocks.get(i + 1), fg));
        }
        body = body.children(items);
        if f.folded {
            let lh =
                theme::px(Token::TextBase) * companion_leading(Token::TextBase, &theme::tokens());
            // `mask-b-from-60%`: the lower two fifths fade out.
            let h = lh * FOLDED_LINES;
            body = body.max_h(h).clip_fade_linear(0.0, 0.0, 0.0, h * 0.4);
        }
    }
    if *t.ctx.can_edit {
        body = style::state_layer(
            body.on_press_tx(on_tx::<S>(|t| {
                t.detail.start_description(&t.ctx, &mut t.out)
            })),
            style::Tone::Quiet,
            false,
        );
    }
    let toggle = f.toggle.map(|(id, label)| {
        let el = rune::row()
            .key(id)
            .label(label.clone())
            .items_center()
            .h(theme::px(Token::CtrlHSm))
            .ml(-sp(0.5))
            .px(sp(2.5))
            .radius(theme::px(Token::RadiusMd))
            .child(
                rune::text(label)
                    .font(base(Token::TextXs, Token::FontWeightRegular))
                    .color(theme::c(Token::MutedForeground)),
            )
            .on_press(on::<S>(|t| t.detail.toggle_description()));
        style::state_layer(el, style::Tone::Quiet, false)
    });
    rune::col().w_full().child(body).children(toggle)
}

/// Draws `SubtasksFacts` and the add line (old `detail_subtasks.rs` `subtasks_section`).
pub fn subtasks_view<S: TasksHost>(t: &TasksUi, o: &mut Overlays) -> El {
    let Some(f) = t.detail.subtasks(&t.ctx) else {
        return rune::el();
    };
    let editable = *t.ctx.can_edit;
    let mut head = CollectionHeader::new("Subtasks");
    if let Some(c) = &f.count {
        head = head.count(c.clone());
    }
    if editable {
        head = head.action(
            IconButton::new(IconName::Plus, "Add subtask")
                .key("detail-subtask-add")
                .on_press_tx(on_tx::<S>(|t| t.detail.start_subtask(&t.ctx, &mut t.out)))
                .build(),
        );
    }
    let mut header = rune::row()
        .key("detail-subtasks")
        .label(f.label.clone())
        .child(head.build().grow(1.0));
    if !f.rows.is_empty() {
        header = header.mb(sp(1.));
    }
    let mut rows = rune::col();
    for r in &f.rows {
        let id = r.id.clone();
        let check = CompleteToggle::new(format!("subtask-{}-check", r.id), r.done)
            .disabled(!editable)
            .on_toggle(on::<S>(move |t| {
                t.detail.toggle_subtask(&id, &t.ctx, &mut t.out)
            }))
            .build();
        let color = theme::c(if r.closed {
            Token::MutedForeground
        } else {
            Token::Foreground
        });
        let mut title = rune::text(r.title.clone())
            .font(base(Token::TextBase, Token::FontWeightRegular))
            .color(color)
            .wrap();
        if r.closed {
            let n = r.title.len();
            title = title.strike(0, n, Some(color));
        }
        let name = rune::row()
            .key(format!("subtask-{}", r.id))
            .label(r.title.clone())
            .py(sp(0.5))
            .grow(1.0)
            .shrink()
            .min_w(0.0)
            .child(title.grow(1.0).shrink().min_w(0.0));
        let name = detail_menu::<S>(
            t,
            Some(DetailMenu::Subtask(r.id.clone())),
            &format!("subtask-{}", r.id),
            name,
            o,
        )
        .grow(1.0)
        .shrink()
        .min_w(0.0);
        let due = r.due.as_ref().map(|d| {
            rune::text(d.clone())
                .font(base(Token::TextXs, Token::FontWeightRegular).features("'tnum' 1"))
                .color(theme::c(Token::MutedForeground))
        });
        let face = r.face.as_ref().map(|(uid, name)| {
            let a = AssigneeAvatar::new(format!("subtask-{}-face", r.id)).size(AssigneeSize::Icon);
            if name.is_empty() {
                a.unknown()
            } else {
                a.person(uid.clone(), name.clone(), None)
            }
            .build()
        });
        rows = rows.child(
            rune::row()
                .key(format!("subtask-{}-row", r.id))
                .items_center()
                .gap(sp(2.))
                .min_h(theme::px(Token::RowH))
                .px(sp(1.))
                .radius(theme::px(Token::RadiusMd))
                .hover_fill(theme::c(Token::StateHover))
                .child(check)
                .child(rune::row().grow(1.0).shrink().min_w(0.0).child(name))
                .children(due)
                .children(face),
        );
    }
    let field = (editable && t.detail.subtask_adding).then(|| {
        rune::row().w_full().mt(sp(1.)).child(
            TextBox::<S>::new(SUBTASK_KEY)
                .placeholder("Add subtask")
                .on_submit(|t| t.detail.commit_subtask(&t.ctx, &mut t.out))
                .on_cancel(|t| t.detail.cancel_subtask())
                .build(
                    &t.detail.subtask_draft,
                    |s: &mut S| &mut s.tasks().detail.subtask_draft,
                    false,
                ),
        )
    });
    rune::col()
        .key("detail-subtasks-section")
        .child(header)
        .child(rows)
        .children(field)
}

/// Draws the comment box: `composer`, @ and send (old `detail_fields.rs` `composer_box`).
pub fn composer_view<S: TasksHost>(t: &TasksUi) -> El {
    let d = &t.detail;
    let placeholder = if d.editing_comment.is_some() {
        "Edit comment…"
    } else {
        "Leave a comment…"
    };
    let field = TextBox::<S>::new(COMPOSER_KEY)
        .placeholder(placeholder)
        .lines(1, 8)
        .flush()
        .text_size(Token::TextSm)
        .on_submit(|t| t.detail.post_comment(&t.ctx, &mut t.out))
        .build(
            &d.composer,
            |s: &mut S| &mut s.tasks().detail.composer,
            true,
        );
    rune::row()
        .key("feed-composer")
        .items_end()
        .gap(sp(1.))
        // `py-1` and the 1 px border, which takes no room in a rune box.
        .py(sp(1.) + sp(0.25))
        .pr(sp(1.))
        .pl(sp(3.))
        .radius(theme::px(Token::RadiusLg))
        .border(1.0, theme::c(Token::Hairline))
        .child(
            // The textarea's `min-h-6 py-0.5`, one line of `leading-relaxed` text.
            rune::row()
                .grow(1.0)
                .shrink()
                .min_w(0.0)
                .self_center()
                .items_center()
                .min_h(theme::px(Token::CtrlHSm))
                .py(sp(0.5))
                .child(field),
        )
        .child(
            IconButton::new(IconName::AtSign, "Mention someone")
                .key("feed-composer-mention")
                .size(IconButtonSize::Sm)
                .on_press_tx(on_tx::<S>(|t| t.detail.mention(&mut t.out)))
                .build(),
        )
        .child(
            IconButton::new(IconName::ArrowUp, "Comment")
                .key("feed-composer-send")
                .size(IconButtonSize::Sm)
                .disabled(!d.can_post())
                .on_press(on::<S>(|t| t.detail.post_comment(&t.ctx, &mut t.out)))
                .build(),
        )
}
