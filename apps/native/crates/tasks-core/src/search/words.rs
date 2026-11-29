//! A description's words as people read them (`descriptionPlainText`), from either stored form: the
//! old editor HTML (tags, attributes and a reference's stored text dropped, RF-1) or Markdown
//! (symbols, link addresses and references dropped; a date chip reads as its date).
//!
//! Simplification against the TS: the HTML is read for its words directly rather than through
//! the full HTML → Markdown conversion, and no length cap or cache applies.

const HTML_TAGS: [&str; 25] = [
    "p",
    "div",
    "ul",
    "ol",
    "li",
    "blockquote",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "pre",
    "span",
    "br",
    "b",
    "strong",
    "i",
    "em",
    "u",
    "s",
    "del",
    "code",
    "a",
    "time",
];
const BLOCK_TAGS: [&str; 13] = [
    "p",
    "div",
    "li",
    "br",
    "blockquote",
    "ul",
    "ol",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
];
const DROPPED: [&str; 8] = [
    "script", "style", "noscript", "iframe", "object", "embed", "template", "head",
];

/// The old editor HTML, told from Markdown by its first tag (`isHtmlDescription`).
pub fn is_html_description(value: &str) -> bool {
    let Some(rest) = value.trim_start().strip_prefix('<') else {
        return false;
    };
    let len = rest.bytes().take_while(u8::is_ascii_alphanumeric).count();
    let name = rest[..len].to_ascii_lowercase();
    let next = rest[len..].chars().next();
    HTML_TAGS.contains(&name.as_str())
        && matches!(next, Some(c) if c.is_whitespace() || c == '/' || c == '>')
}

/// The description's words, lower-cased, for search (`descriptionText`).
pub fn description_text(description: &str) -> String {
    description_words(description).to_lowercase()
}

/// The description's words as it shows them, case kept (`descriptionWords`).
pub fn description_words(description: &str) -> String {
    if description.is_empty() {
        String::new()
    } else if is_html_description(description) {
        html_words(description)
    } else {
        markdown_words(description)
    }
}

fn decode_entity(code: &str) -> Option<char> {
    if let Some(hex) = code.strip_prefix("#x").or_else(|| code.strip_prefix("#X")) {
        return u32::from_str_radix(hex, 16).ok().and_then(char::from_u32);
    }
    if let Some(dec) = code.strip_prefix('#') {
        return dec.parse().ok().and_then(char::from_u32);
    }
    match code.to_ascii_lowercase().as_str() {
        "amp" => Some('&'),
        "lt" => Some('<'),
        "gt" => Some('>'),
        "quot" => Some('"'),
        "apos" => Some('\''),
        "nbsp" => Some(' '),
        _ => None,
    }
}

fn decode_entities(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(at) = rest.find('&') {
        out.push_str(&rest[..at]);
        let tail = &rest[at..];
        let decoded = tail
            .find(';')
            .filter(|&e| (2..=12).contains(&e))
            .and_then(|e| decode_entity(&tail[1..e]).map(|c| (c, e + 1)));
        match decoded {
            Some((c, len)) => {
                out.push(c);
                rest = &tail[len..];
            }
            None => {
                out.push('&');
                rest = &tail[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

/// HTML's words: tags dropped (and the content of script-like ones), entities decoded, a
/// reference's stored text left out, one line per block.
fn html_words(html: &str) -> String {
    let mut words = String::new();
    let mut i = 0;
    while i < html.len() {
        let Some(lt) = html[i..].find('<').map(|p| p + i) else {
            words.push_str(&decode_entities(&html[i..]));
            break;
        };
        words.push_str(&decode_entities(&html[i..lt]));
        if html[lt..].starts_with("<!--") {
            i = html[lt + 4..]
                .find("-->")
                .map_or(html.len(), |e| lt + 4 + e + 3);
            continue;
        }
        let Some(gt) = html[lt + 1..].find('>').map(|p| p + lt + 1) else {
            words.push_str(&decode_entities(&html[lt..]));
            break;
        };
        let body = &html[lt + 1..gt];
        let bare = body.trim_start_matches('/');
        let len = bare
            .bytes()
            .take_while(|b| b.is_ascii_alphanumeric() || *b == b'-')
            .count();
        if len == 0 || !bare.starts_with(|c: char| c.is_ascii_alphabetic()) {
            // A "<" that opens no tag is a word.
            words.push('<');
            i = lt + 1;
            continue;
        }
        let name = bare[..len].to_ascii_lowercase();
        i = gt + 1;
        if body.contains("data-lexical-entity-ref") {
            words.push(' ');
            i = html[i..].find("</span").map_or(html.len(), |p| p + i);
        } else if !body.starts_with('/') && DROPPED.contains(&name.as_str()) {
            let close = format!("</{name}");
            i = html[i..].find(&close).map_or(html.len(), |p| p + i);
        } else if BLOCK_TAGS.contains(&name.as_str()) {
            words.push('\n');
        }
    }
    words
        .split('\n')
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

/// A line's leading quote markers, list marker and checkbox, dropped.
fn strip_line_start(line: &str) -> &str {
    let mut s = line.trim_start_matches([' ', '\t']);
    while let Some(r) = s.strip_prefix('>') {
        s = r
            .strip_prefix(' ')
            .unwrap_or(r)
            .trim_start_matches([' ', '\t']);
    }
    let after_marker = if let Some(r) = s.strip_prefix(['-', '*', '+']) {
        Some(r)
    } else {
        let digits = s.bytes().take_while(u8::is_ascii_digit).count();
        if (1..=9).contains(&digits) {
            s[digits..].strip_prefix(['.', ')'])
        } else {
            None
        }
    };
    if let Some(r) = after_marker {
        if r.starts_with([' ', '\t']) {
            s = r.trim_start_matches([' ', '\t']);
        }
    }
    strip_checkbox(s)
}

fn strip_checkbox(s: &str) -> &str {
    for b in ["[ ]", "[x]", "[X]", "[]"] {
        if let Some(r) = s.strip_prefix(b) {
            if r.starts_with([' ', '\t']) {
                return r.trim_start_matches([' ', '\t']);
            }
        }
    }
    s
}

/// A Markdown link at the start of `s` (an image too): its label, address, title and length.
fn link_at(s: &str) -> Option<(&str, &str, Option<&str>, usize)> {
    let start = usize::from(s.starts_with('!'));
    let rest = s[start..].strip_prefix('[')?;
    let close = rest.find([']', '[', '\n'])?;
    if !rest[close..].starts_with("](") {
        return None;
    }
    let label = &rest[..close];
    let after = &rest[close + 2..];
    let (address, mut used) = if let Some(r) = after.strip_prefix('<') {
        let end = r.find(['<', '>', '[', ']', '\n'])?;
        if !r[end..].starts_with('>') {
            return None;
        }
        (&r[..end], end + 2)
    } else {
        let end = after
            .find(|c: char| matches!(c, '(' | ')' | '[' | ']') || c.is_whitespace())
            .unwrap_or(after.len());
        (&after[..end], end)
    };
    let mut title = None;
    if let Some(r) = after[used..].strip_prefix(" \"") {
        let end = r.find(['"', '[', ']', '\n'])?;
        if !r[end..].starts_with('"') {
            return None;
        }
        title = Some(&r[..end]);
        used += end + 3;
    }
    if !after[used..].starts_with(')') {
        return None;
    }
    Some((label, address, title, start + 1 + close + 2 + used + 1))
}

fn is_iso_day(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10
        && b.iter().enumerate().all(|(i, c)| match i {
            4 | 7 => *c == b'-',
            _ => c.is_ascii_digit(),
        })
}

/// A Moduo reference's address (`moduo://<type>/<id>`) split, when it is one.
fn moduo_reference(address: &str) -> Option<(&str, &str)> {
    let (kind, id) = address.strip_prefix("moduo://")?.split_once('/')?;
    let kind_ok = kind.starts_with(|c: char| c.is_ascii_lowercase())
        && kind
            .chars()
            .all(|c| c.is_ascii_lowercase() || c == '_' || c == '-');
    let id_ok = !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    (kind_ok && id_ok).then_some((kind, id))
}

/// Links as their labels; references left out; a date chip as its date.
fn replace_links(text: &str) -> String {
    let mut out = String::new();
    let mut i = 0;
    while let Some(c) = text[i..].chars().next() {
        if c == '[' || c == '!' {
            if let Some((label, address, title, len)) = link_at(&text[i..]) {
                let reference = moduo_reference(address)
                    .filter(|_| title.is_none_or(|t| matches!(t, "link" | "chip" | "card")));
                match reference {
                    Some(("date", id)) if is_iso_day(id) => out.push_str(label),
                    Some(_) => out.push(' '),
                    None => out.push_str(label),
                }
                i += len;
                continue;
            }
        }
        out.push(c);
        i += c.len_utf8();
    }
    out
}

fn is_word_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

/// Drops the markers of `marker`-pairs (`edge`: only at a word's edges, so snake_case stays).
fn drop_pairs(chars: &[char], drop: &mut [bool], marker: char, edge: bool) {
    let n = chars.len();
    let escaped = |i: usize| i > 0 && chars[i - 1] == '\\';
    let mut i = 0;
    while i < n {
        let opens = chars[i] == marker
            && !drop[i]
            && !escaped(i)
            && (!edge || i == 0 || !is_word_char(chars[i - 1]))
            && chars
                .get(i + 1)
                .is_some_and(|c| !c.is_whitespace() && *c != marker && *c != '\\');
        if !opens {
            i += 1;
            continue;
        }
        let Some(j) = (i + 2..n).find(|&j| chars[j] == marker && !drop[j]) else {
            break;
        };
        let inner_ok = !chars[j - 1].is_whitespace() && chars[j - 1] != '\\';
        let edge_ok = !edge || chars.get(j + 1).is_none_or(|c| !is_word_char(*c));
        if inner_ok && edge_ok {
            drop[i] = true;
            drop[j] = true;
            i = j + 1;
        } else {
            i += 1;
        }
    }
}

/// Emphasis markers dropped (every unescaped `**` and `~~`, `*x*` pairs, `_x_` at word edges)
/// and backslash escapes of punctuation undone.
fn strip_emphasis(line: &str) -> String {
    let chars: Vec<char> = line.chars().collect();
    let n = chars.len();
    let mut drop = vec![false; n];
    let mut i = 0;
    while i + 1 < n {
        let double = (chars[i] == '*' || chars[i] == '~') && chars[i + 1] == chars[i];
        if double && (i == 0 || chars[i - 1] != '\\') {
            drop[i] = true;
            drop[i + 1] = true;
            i += 2;
        } else {
            i += 1;
        }
    }
    drop_pairs(&chars, &mut drop, '*', false);
    drop_pairs(&chars, &mut drop, '_', true);
    let mut out = String::new();
    let mut k = 0;
    while k < n {
        if !drop[k] {
            if chars[k] == '\\' && chars.get(k + 1).is_some_and(char::is_ascii_punctuation) {
                out.push(chars[k + 1]);
                k += 2;
                continue;
            }
            out.push(chars[k]);
        }
        k += 1;
    }
    out
}

fn markdown_words(md: &str) -> String {
    let lines: Vec<&str> = md.split('\n').map(strip_line_start).collect();
    let linked = replace_links(&lines.join("\n")).replace('\u{60}', "");
    linked
        .split('\n')
        .map(strip_emphasis)
        .collect::<Vec<_>>()
        .join("\n")
}
