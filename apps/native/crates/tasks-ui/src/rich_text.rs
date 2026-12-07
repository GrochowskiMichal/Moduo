//! Reading Markdown as React's editors show it at rest (NV-12): the description's blocks
//! (`DESCRIPTION_TRANSFORMERS`, `description-markdown.ts`: paragraphs, bullet and numbered lists,
//! fenced code; no headings, so "## Goal" stays its own words) and their inline marks (bold, code,
//! web links), and a comment's text (`CommentBody`: words as written, `moduo://` references as
//! chips, so a mention's Markdown shows around its chip and **bold** stays literal).
//!
//! Text is laid out a word at a time in a wrapping row, so a long paragraph breaks where the web
//! breaks it: at the spaces.

use moduo_tokens::Token;
use moduo_ui::findable;
use moduo_ui::gpui::{div, prelude::*, AnyElement, App, Div, FontWeight, SharedString};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;

/// An inline piece of a line.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Inline {
    Text(String),
    Bold(String),
    Code(String),
    Link { label: String, url: String },
}

impl Inline {
    pub fn plain(&self) -> &str {
        match self {
            Inline::Text(s) | Inline::Bold(s) | Inline::Code(s) => s,
            Inline::Link { label, .. } => label,
        }
    }
}

/// Bold (`**x**`), code (`\`x\``) and web links (`[label](https://…)`); everything else as written.
pub fn inline(s: &str) -> Vec<Inline> {
    let mut out = Vec::new();
    let mut text = String::new();
    let mut rest = s;
    let flush = |text: &mut String, out: &mut Vec<Inline>| {
        if !text.is_empty() {
            out.push(Inline::Text(std::mem::take(text)));
        }
    };
    while let Some(c) = rest.chars().next() {
        if let Some(r) = rest.strip_prefix("**") {
            if let Some(end) = r.find("**").filter(|e| *e > 0) {
                flush(&mut text, &mut out);
                out.push(Inline::Bold(r[..end].to_string()));
                rest = &r[end + 2..];
                continue;
            }
        }
        if let Some(r) = rest.strip_prefix('`') {
            if let Some(end) = r.find('`').filter(|e| *e > 0) {
                flush(&mut text, &mut out);
                out.push(Inline::Code(r[..end].to_string()));
                rest = &r[end + 1..];
                continue;
            }
        }
        if let Some(r) = rest.strip_prefix('[') {
            if let Some(mid) = r.find("](") {
                let label = &r[..mid];
                let after = &r[mid + 2..];
                if let Some(end) = after.find(')') {
                    let url = &after[..end];
                    if !label.is_empty()
                        && !label.contains('[')
                        && (url.starts_with("http://") || url.starts_with("https://"))
                    {
                        flush(&mut text, &mut out);
                        out.push(Inline::Link {
                            label: label.to_string(),
                            url: url.to_string(),
                        });
                        rest = &after[end + 1..];
                        continue;
                    }
                }
            }
        }
        text.push(c);
        rest = &rest[c.len_utf8()..];
    }
    flush(&mut text, &mut out);
    out
}

/// A description block.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Block {
    Para(String),
    /// A list item: its marker ("•" or "1.") and its text.
    Item(String, String),
    /// An item of a list inside an item (indented two or more spaces): its marker and text.
    SubItem(String, String),
    /// A `> ` line (Lexical's quote).
    Quote(String),
    Code(String),
}

/// The blocks of some description lines: each line its own paragraph (Lexical's import), blank
/// lines dropped, `- `/`* `/`+ ` and `1. ` items, \`\`\` fences.
pub fn blocks(lines: &[&str]) -> Vec<Block> {
    let mut out = Vec::new();
    let mut code: Option<Vec<String>> = None;
    for l in lines {
        if l.trim_start().starts_with("```") {
            match code.take() {
                Some(c) => out.push(Block::Code(c.join("\n"))),
                None => code = Some(Vec::new()),
            }
            continue;
        }
        if let Some(c) = code.as_mut() {
            c.push(l.to_string());
            continue;
        }
        let t = l.trim();
        if t.is_empty() {
            continue;
        }
        let nested = l.len() - l.trim_start().len() >= 2;
        let item = |m: String, rest: String| {
            if nested {
                Block::SubItem(m, rest)
            } else {
                Block::Item(m, rest)
            }
        };
        if let Some(rest) = t.strip_prefix("> ") {
            out.push(Block::Quote(rest.to_string()));
            continue;
        }
        if let Some(rest) = ["- ", "* ", "+ "].iter().find_map(|m| t.strip_prefix(m)) {
            out.push(item("•".into(), rest.to_string()));
            continue;
        }
        let digits = t.bytes().take_while(u8::is_ascii_digit).count();
        if digits > 0 && t[digits..].starts_with(". ") {
            out.push(item(
                t[..digits + 1].to_string(),
                t[digits + 2..].to_string(),
            ));
            continue;
        }
        out.push(Block::Para(t.to_string()));
    }
    if let Some(c) = code {
        out.push(Block::Code(c.join("\n")));
    }
    out
}

/// A wrapping row of words.
pub fn flow() -> Div {
    div().flex().flex_wrap().items_baseline().min_w_0()
}

/// Words, one element each, the space kept after each so the row breaks where text would.
pub fn words(row: Div, s: &str, style: impl Fn(Div) -> Div) -> Div {
    let mut row = row;
    for w in s.split_inclusive(' ') {
        // `Label`: the word's exact advance (GPUI's own text rounds each word up a pixel, so a
        // line filled sooner and broke a word early, NV-20).
        row = row.child(style(
            div()
                .whitespace_nowrap()
                .child(moduo_ui::text::Label::new(w.to_string())),
        ));
    }
    row
}

/// Ids handed out across one description: `<prefix>-link-0`, `<prefix>-code-0` …
#[derive(Default)]
pub struct Counters {
    pub link: usize,
    pub code: usize,
}

/// One line's inline pieces into a row.
pub fn inline_row(row: Div, pieces: &[Inline], prefix: &str, n: &mut Counters, cx: &App) -> Div {
    let mut row = row;
    for p in pieces {
        row = match p {
            Inline::Text(s) => words(row, s, |d| d),
            Inline::Bold(s) => words(row, s, |d| d.font_weight(FontWeight::SEMIBOLD)),
            Inline::Code(s) => {
                let id = format!("{prefix}-code-{}", n.code);
                n.code += 1;
                row.child(code_span(id, s, cx))
            }
            Inline::Link { label, .. } => {
                let id = format!("{prefix}-link-{}", n.link);
                n.link += 1;
                row.child(
                    findable(
                        div()
                            .id(SharedString::from(id))
                            .aria_label(SharedString::from(label.clone())),
                    )
                    .flex()
                    .flex_wrap()
                    // `link: "text-primary underline underline-offset-2"` (MARKDOWN_THEME).
                    .text_color(theme::color(cx, Token::Primary))
                    .underline()
                    .children(label.split_inclusive(' ').map(|w| {
                        div()
                            .whitespace_nowrap()
                            .child(moduo_ui::text::Label::new(w.to_string()))
                    })),
                )
            }
        };
    }
    row
}

fn code_span(id: String, s: &str, cx: &App) -> AnyElement {
    text::font(
        findable(
            div()
                .id(SharedString::from(id))
                .aria_label(SharedString::from(s.to_string())),
        ),
        Family::Mono,
        Token::TextSm,
        Token::FontWeightRegular,
        cx,
    )
    .whitespace_nowrap()
    .px(sp(1.))
    .rounded(theme::px(cx, Token::RadiusSm))
    .bg(theme::color(cx, Token::Muted))
    .child(s.to_string())
    .into_any_element()
}

/// A fenced block: mono lines on the muted fill.
pub fn code_block(id: String, s: &str, cx: &App) -> AnyElement {
    text::font(
        findable(
            div()
                .id(SharedString::from(id))
                .aria_label(SharedString::from(s.to_string())),
        ),
        Family::Mono,
        Token::TextSm,
        Token::FontWeightRegular,
        cx,
    )
    // `.desc-code-block`: 8 px by 12, a hairline border on the card fill, relaxed leading.
    .flex()
    .flex_col()
    .py(sp(2.))
    .px(sp(3.))
    .border_1()
    .border_color(theme::color(cx, Token::Border))
    .rounded(theme::px(cx, Token::RadiusMd))
    .bg(theme::color(cx, Token::Card))
    .text_color(theme::color(cx, Token::Foreground))
    .line_height(moduo_ui::gpui::relative(
        theme::tokens(cx)
            .number(Token::LeadingRelaxed)
            .unwrap_or_default(),
    ))
    .children(s.split('\n').map(|l| div().child(l.to_string())))
    .into_any_element()
}

/// A reference you can't open (or of a kind this app doesn't show): the lock and "Private item"
/// (`Reference display="chip"`).
pub fn private_chip(cx: &App) -> AnyElement {
    let muted = theme::color(cx, Token::MutedForeground);
    reference_chip(
        Icon::new(IconName::Lock)
            .size(IconSize::Xs)
            .color(muted)
            .into_any_element(),
        "Private item".into(),
        cx,
    )
}

/// A reference chip: its mark and its words on a hairline pill.
pub fn reference_chip(mark: AnyElement, label: String, cx: &App) -> AnyElement {
    div()
        .flex()
        .flex_none()
        .items_center()
        .gap(sp(1.))
        .px(sp(1.5))
        .rounded(theme::px(cx, Token::RadiusMd))
        .border_1()
        .border_color(theme::color(cx, Token::Hairline))
        .text_color(theme::color(cx, Token::MutedForeground))
        .child(mark)
        .child(label)
        .into_any_element()
}

/// A comment's text in pieces: words, and each `moduo://<kind>/<id>` reference (`splitReferenceText`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CommentPiece {
    Text(String),
    Ref { kind: String, id: String },
}

pub fn comment_pieces(s: &str) -> Vec<CommentPiece> {
    let mut out = Vec::new();
    let mut rest = s;
    while let Some(at) = rest.find("moduo://") {
        let after = &rest[at + 8..];
        let kind_len = after
            .bytes()
            .take_while(|b| b.is_ascii_lowercase() || *b == b'_')
            .count();
        let tail = &after[kind_len..];
        let id_len = tail
            .strip_prefix('/')
            .map(|t| {
                t.bytes()
                    .take_while(|b| b.is_ascii_hexdigit() || *b == b'-')
                    .count()
            })
            .unwrap_or(0);
        if kind_len == 0 || id_len == 0 {
            out.push(CommentPiece::Text(rest[..at + 8].to_string()));
            rest = after;
            continue;
        }
        if at > 0 {
            out.push(CommentPiece::Text(rest[..at].to_string()));
        }
        out.push(CommentPiece::Ref {
            kind: after[..kind_len].to_string(),
            id: tail[1..1 + id_len].to_string(),
        });
        rest = &tail[1 + id_len..];
    }
    if !rest.is_empty() {
        out.push(CommentPiece::Text(rest.to_string()));
    }
    // Neighbouring words join, so a word split by nothing stays one.
    let mut merged: Vec<CommentPiece> = Vec::new();
    for p in out {
        match (merged.last_mut(), p) {
            (Some(CommentPiece::Text(a)), CommentPiece::Text(b)) => a.push_str(&b),
            (_, p) => merged.push(p),
        }
    }
    merged
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marks_come_off_and_headings_stay() {
        assert_eq!(
            inline("Make it **one** thing."),
            vec![
                Inline::Text("Make it ".into()),
                Inline::Bold("one".into()),
                Inline::Text(" thing.".into())
            ]
        );
        assert_eq!(
            blocks(&["## Goal", "", "- a", "2. b", "```", "x", "```"]),
            vec![
                Block::Para("## Goal".into()),
                Block::Item("•".into(), "a".into()),
                Block::Item("2.".into(), "b".into()),
                Block::Code("x".into())
            ]
        );
    }

    #[test]
    fn a_mention_keeps_its_markdown_around_the_chip() {
        let id = "11111111-1111-4111-8111-111111111111";
        assert_eq!(
            comment_pieces(&format!("Hi [@Ana](moduo://person/{id}) ok")),
            vec![
                CommentPiece::Text("Hi [@Ana](".into()),
                CommentPiece::Ref {
                    kind: "person".into(),
                    id: id.into()
                },
                CommentPiece::Text(") ok".into()),
            ]
        );
    }
}
