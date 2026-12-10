//! Reading Markdown as React's editors show it at rest (NV-12): the description's blocks
//! (`DESCRIPTION_TRANSFORMERS`, `description-markdown.ts`: paragraphs, bullet and numbered lists,
//! fenced code; no headings, so "## Goal" stays its own words) and their inline marks (bold, code,
//! web links), and a comment's text (`CommentBody`: words as written, `moduo://` references as
//! chips, so a mention's Markdown shows around its chip and **bold** stays literal).
//!
//! Pure: the drawing lays the pieces out a word at a time in a wrapping row, so a long paragraph
//! breaks where the web breaks it (old `rich_text.rs`).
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

/// Ids handed out across one description: `<prefix>-link-0`, `<prefix>-code-0` …
#[derive(Default, Debug)]
pub struct Counters {
    pub link: usize,
    pub code: usize,
}

impl Counters {
    /// The id of an inline piece (a link or a code span), counted across the description; None
    /// for plain words.
    pub fn id_of(&mut self, prefix: &str, piece: &Inline) -> Option<String> {
        match piece {
            Inline::Code(_) => {
                let id = format!("{prefix}-code-{}", self.code);
                self.code += 1;
                Some(id)
            }
            Inline::Link { .. } => {
                let id = format!("{prefix}-link-{}", self.link);
                self.link += 1;
                Some(id)
            }
            _ => None,
        }
    }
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
