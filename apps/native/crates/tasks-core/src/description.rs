//! A task's description as the one Markdown dialect (`supabase/functions/_shared/description-markdown.ts`),
//! its reading half: the reference syntax, the code a description holds, its words and `moduo://`
//! links in order, the items it references, and defusing words that would read as a link.
//!
//! The traps this file exists for:
//!   - **A crafted description can't stall a reader**: every scan is one pass, by hand, with no
//!     backtracking (the link pattern's label holds no `[`, so a run of `[` costs one short scan
//!     each).
//!   - **A link inside code links nothing**: fences are backticks only, and an escaped backtick
//!     opens nothing.
//!   - **Words never turn into a reference**: a `](` whose address reads as `moduo:` (however it is
//!     spelled) keeps its `(` as `&#40;`.

/// The word a reference is labelled with: its kind, never its title (`referenceWord`).
pub fn reference_word(kind: &str) -> &'static str {
    match kind {
        "task" => "task",
        "email" | "email_thread" => "email",
        "contact" => "contact",
        "company" => "company",
        "note" => "note",
        "event" => "event",
        "project" | "bucket" => "project",
        "tag" => "tag",
        _ => "item",
    }
}

/// A reference as the description stores it; a chip (the default) has no title.
pub fn reference_markdown(kind: &str, id: &str, display: Option<&str>) -> String {
    let shown = display.filter(|d| matches!(*d, "link" | "card"));
    match shown {
        Some(d) => format!("[{}](moduo://{kind}/{id} \"{d}\")", reference_word(kind)),
        None => format!("[{}](moduo://{kind}/{id})", reference_word(kind)),
    }
}

/// A date chip as the description stores it.
pub fn date_markdown(day: &str, label: &str) -> String {
    let clean: String = label
        .chars()
        .filter(|c| !matches!(c, '[' | ']' | '\n'))
        .collect();
    format!(
        "[{}](moduo://date/{day})",
        if clean.is_empty() { day } else { &clean }
    )
}

/// A piece of a description's Markdown: words, or a `moduo://` link.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum DescriptionToken {
    Text(String),
    Link {
        label: String,
        kind: String,
        id: String,
        display: Option<String>,
        /// The link as written.
        raw: String,
        /// Inside a fenced block or an inline code span.
        in_code: bool,
    },
}

fn escaped_at(line: &[u8], at: usize) -> bool {
    let mut n = 0;
    let mut i = at;
    while i > 0 && line[i - 1] == b'\\' {
        n += 1;
        i -= 1;
    }
    n % 2 == 1
}

/// The run of 3+ backticks a line opens with (after spaces and tabs), its length.
fn fence_of(line: &str) -> Option<usize> {
    let t = line.trim_start_matches([' ', '\t']);
    let n = t.bytes().take_while(|b| *b == b'`').count();
    (n >= 3).then_some(n)
}

/// Where the code is, as [start, end) byte offsets in order (`codeRanges`).
pub fn code_ranges(markdown: &str) -> Vec<(usize, usize)> {
    let mut ranges = Vec::new();
    let mut offset = 0;
    let mut fence: Option<(usize, usize)> = None;
    for line in markdown.split('\n') {
        let line_end = offset + line.len();
        let open = fence_of(line);
        if let Some((len, start)) = fence {
            if open.is_some_and(|n| n >= len) && line.trim().bytes().all(|b| b == b'`') {
                ranges.push((start, line_end));
                fence = None;
            }
        } else if let Some(n) = open {
            fence = Some((n, offset));
        } else if line.contains('`') {
            let b = line.as_bytes();
            // (position, length, escaped)
            let mut runs: Vec<(usize, usize, bool)> = Vec::new();
            let mut i = 0;
            while i < b.len() {
                if b[i] != b'`' {
                    i += 1;
                    continue;
                }
                let mut j = i;
                while j < b.len() && b[j] == b'`' {
                    j += 1;
                }
                runs.push((i, j - i, escaped_at(b, i)));
                i = j;
            }
            let mut by_len: std::collections::HashMap<usize, Vec<usize>> = Default::default();
            for (k, r) in runs.iter().enumerate() {
                by_len.entry(r.1).or_default().push(k);
            }
            let mut next: std::collections::HashMap<usize, usize> = Default::default();
            let mut k = 0;
            while k < runs.len() {
                let (pos, len, esc) = runs[k];
                if esc {
                    k += 1;
                    continue;
                }
                let list = &by_len[&len];
                let mut p = *next.get(&len).unwrap_or(&0);
                while p < list.len() && list[p] <= k {
                    p += 1;
                }
                next.insert(len, p);
                if p >= list.len() {
                    k += 1;
                    continue;
                }
                let close = list[p];
                ranges.push((offset + pos, offset + runs[close].0 + len));
                k = close + 1;
            }
        }
        offset = line_end + 1;
    }
    if let Some((_, start)) = fence {
        ranges.push((start, markdown.len()));
    }
    ranges.sort();
    ranges
}

/// A `[label](moduo://type/id "display")` link starting at `i` (a `[`), its end and parts.
fn link_at(s: &str, i: usize) -> Option<(usize, String, String, String, Option<String>)> {
    let b = s.as_bytes();
    let mut j = i + 1;
    while j < b.len() && !matches!(b[j], b'[' | b']' | b'\n') {
        j += 1;
    }
    if j >= b.len() || b[j] != b']' {
        return None;
    }
    let label = &s[i + 1..j];
    let rest = &s[j + 1..];
    let rest = rest.strip_prefix("(moduo://")?;
    let rb = rest.as_bytes();
    if rb.is_empty() || !rb[0].is_ascii_lowercase() {
        return None;
    }
    let mut t = 1;
    while t < rb.len() && (rb[t].is_ascii_lowercase() || rb[t] == b'_' || rb[t] == b'-') {
        t += 1;
    }
    if t >= rb.len() || rb[t] != b'/' {
        return None;
    }
    let kind = &rest[..t];
    let mut d = t + 1;
    while d < rb.len() && (rb[d].is_ascii_alphanumeric() || rb[d] == b'-') {
        d += 1;
    }
    if d == t + 1 {
        return None;
    }
    let id = &rest[t + 1..d];
    let mut after = &rest[d..];
    let mut display = None;
    for word in ["link", "chip", "card"] {
        let quoted = format!(" \"{word}\")");
        if after.starts_with(&quoted) {
            display = Some(word.to_string());
            after = &after[quoted.len() - 1..];
            break;
        }
    }
    let after = after.strip_prefix(')')?;
    let end = s.len() - after.len();
    Some((
        end,
        label.to_string(),
        kind.to_string(),
        id.to_string(),
        display,
    ))
}

/// Words and links in order, every character kept (`descriptionTokens`).
pub fn description_tokens(markdown: &str) -> Vec<DescriptionToken> {
    let code = code_ranges(markdown);
    let mut out = Vec::new();
    let mut range = 0;
    let mut at = 0;
    let mut i = 0;
    let b = markdown.as_bytes();
    while i < b.len() {
        if b[i] != b'[' {
            i += 1;
            continue;
        }
        let Some((end, label, kind, id, display)) = link_at(markdown, i) else {
            i += 1;
            continue;
        };
        while range < code.len() && code[range].1 <= i {
            range += 1;
        }
        let in_code = range < code.len() && code[range].0 <= i;
        if i > at {
            out.push(DescriptionToken::Text(markdown[at..i].to_string()));
        }
        out.push(DescriptionToken::Link {
            label,
            kind,
            id,
            display,
            raw: markdown[i..end].to_string(),
            in_code,
        });
        at = end;
        i = end;
    }
    if at < markdown.len() {
        out.push(DescriptionToken::Text(markdown[at..].to_string()));
    }
    out
}

/// The items a description references, each once, in order (dates aren't items).
pub fn description_references(markdown: &str) -> Vec<(String, String)> {
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for t in description_tokens(markdown) {
        if let DescriptionToken::Link {
            kind,
            id,
            in_code: false,
            ..
        } = t
        {
            if kind != "date" && seen.insert(format!("{kind}:{id}")) {
                out.push((kind, id));
            }
        }
    }
    out
}

const ADDRESS_LOOK: usize = 128;

fn decode_once(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let b = s.as_bytes();
    let mut i = 0;
    while i < b.len() {
        let c = b[i];
        if matches!(c, b'\\' | b'<') || (c as char).is_whitespace() {
            i += 1;
            continue;
        }
        if c == b'&' {
            let rest = &s[i..];
            let lower = rest.to_ascii_lowercase();
            if lower.starts_with("&#x") {
                let digits: String = rest[3..]
                    .chars()
                    .take_while(|c| c.is_ascii_hexdigit())
                    .collect();
                if !digits.is_empty() {
                    let mut adv = 3 + digits.len();
                    if rest[adv..].starts_with(';') {
                        adv += 1;
                    }
                    if let Some(ch) = u32::from_str_radix(&digits, 16)
                        .ok()
                        .and_then(char::from_u32)
                    {
                        out.push(ch);
                    }
                    i += adv;
                    continue;
                }
            } else if lower.starts_with("&#") {
                let digits: String = rest[2..]
                    .chars()
                    .take_while(|c| c.is_ascii_digit())
                    .collect();
                if !digits.is_empty() {
                    let mut adv = 2 + digits.len();
                    if rest[adv..].starts_with(';') {
                        adv += 1;
                    }
                    if let Some(ch) = digits.parse::<u32>().ok().and_then(char::from_u32) {
                        out.push(ch);
                    }
                    i += adv;
                    continue;
                }
            } else if lower.starts_with("&colon") {
                out.push(':');
                i += if lower.starts_with("&colon;") { 7 } else { 6 };
                continue;
            } else if lower.starts_with("&amp") {
                out.push('&');
                i += if lower.starts_with("&amp;") { 5 } else { 4 };
                continue;
            }
        }
        let ch = s[i..].chars().next().unwrap_or('\0');
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

/// Whether a link address reads as the app's `moduo:` scheme, however it is spelled.
pub fn reads_as_moduo_address(address: &str) -> bool {
    let mut end = address.len().min(ADDRESS_LOOK);
    while !address.is_char_boundary(end) {
        end -= 1;
    }
    let mut plain = address[..end].to_string();
    for _ in 0..4 {
        let decoded = decode_once(&plain);
        if decoded == plain {
            break;
        }
        plain = decoded;
    }
    let cleaned: String = plain
        .chars()
        .filter(|c| !matches!(c, '\\' | '<') && !c.is_whitespace())
        .take(6)
        .collect();
    cleaned.to_lowercase() == "moduo:"
}

/// Words that would read as a `moduo:` link keep their `(` as `&#40;` (`defuseReferences`).
pub fn defuse_references(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut at = 0;
    let mut from = 0;
    while let Some(off) = text[from..].find("](") {
        let i = from + off;
        let mut start = i + 2;
        let b = text.as_bytes();
        while start < b.len()
            && (b[start] == b'\\' || b[start] == b'<' || (b[start] as char).is_whitespace())
        {
            start += 1;
        }
        let mut look_end = (start + ADDRESS_LOOK).min(text.len());
        while !text.is_char_boundary(look_end) {
            look_end -= 1;
        }
        if reads_as_moduo_address(&text[start..look_end]) {
            out.push_str(&text[at..i]);
            out.push_str("]&#40;");
            at = i + 2;
        }
        from = i + 2;
    }
    out.push_str(&text[at..]);
    out
}

/// "2 tasks · 1 note" for references by kind, in first-seen order (`hiddenCounts`).
pub fn hidden_counts(kinds: &[String]) -> String {
    let mut order: Vec<(&'static str, usize)> = Vec::new();
    for k in kinds {
        let noun = reference_word(k);
        match order.iter_mut().find(|(n, _)| *n == noun) {
            Some(e) => e.1 += 1,
            None => order.push((noun, 1)),
        }
    }
    order
        .iter()
        .map(|(n, c)| {
            format!(
                "{c} {}",
                if *c == 1 {
                    n.to_string()
                } else {
                    format!("{n}s")
                }
            )
        })
        .collect::<Vec<_>>()
        .join(" · ")
}
