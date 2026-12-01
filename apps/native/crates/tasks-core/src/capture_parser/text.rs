//! Small text helpers the parser shares: ASCII word boundaries (JavaScript's \b) and the
//! whitespace clean-ups the TypeScript did with regular expressions.

/// An ASCII word byte (JavaScript's \w).
pub(super) fn is_word(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

/// The byte at `i`, or 0 past the end.
pub(super) fn at(b: &[u8], i: usize) -> u8 {
    b.get(i).copied().unwrap_or(0)
}

/// JavaScript's \b at byte `i`.
pub(super) fn boundary(b: &[u8], i: usize) -> bool {
    let left = i > 0 && is_word(b[i - 1]);
    let right = i < b.len() && is_word(b[i]);
    left != right
}

pub(super) fn is_ws(b: u8) -> bool {
    matches!(b, b' ' | b'\t' | b'\n' | b'\r' | 0x0b | 0x0c)
}

/// Past any ASCII whitespace from `i`.
pub(super) fn skip_ws(b: &[u8], mut i: usize) -> usize {
    while i < b.len() && is_ws(b[i]) {
        i += 1;
    }
    i
}

/// The end of the run of bytes from `i` that satisfy `f`.
pub(super) fn run(b: &[u8], mut i: usize, f: impl Fn(u8) -> bool) -> usize {
    while i < b.len() && f(b[i]) {
        i += 1;
    }
    i
}

/// Does `b` hold the word `w` at `i`, ending on a word boundary?
pub(super) fn word_at(b: &[u8], i: usize, w: &[u8]) -> bool {
    b.len() >= i + w.len() && &b[i..i + w.len()] == w && !is_word(at(b, i + w.len()))
}

/// Every whitespace run as one space, no space before `punct`, trimmed.
pub(super) fn tidy(s: &str, punct: &[char]) -> String {
    let mut out = String::with_capacity(s.len());
    let mut space = false;
    for c in s.chars() {
        if c.is_whitespace() {
            space = true;
            continue;
        }
        if space && !punct.contains(&c) && !out.is_empty() {
            out.push(' ');
        }
        space = false;
        out.push(c);
    }
    out
}

/// Two or more whitespace characters as one space (`/\s{2,}/g`), trimmed.
pub(super) fn squeeze(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut pending = String::new();
    for c in s.chars() {
        if c.is_whitespace() {
            pending.push(c);
            continue;
        }
        flush(&mut out, &mut pending);
        out.push(c);
    }
    flush(&mut out, &mut pending);
    out.trim().to_string()
}

fn flush(out: &mut String, pending: &mut String) {
    if pending.chars().count() >= 2 {
        out.push(' ');
    } else {
        out.push_str(pending);
    }
    pending.clear();
}

/// `[start, end)` ranges sorted and merged where they touch or overlap.
pub(super) fn merge(ranges: &[(usize, usize)]) -> Vec<(usize, usize)> {
    let mut sorted: Vec<(usize, usize)> = ranges
        .iter()
        .map(|&(a, b)| (a.min(b), a.max(b)))
        .filter(|&(a, b)| b > a)
        .collect();
    sorted.sort();
    let mut out: Vec<(usize, usize)> = Vec::new();
    for (a, b) in sorted {
        match out.last_mut() {
            Some(last) if a <= last.1 => last.1 = last.1.max(b),
            _ => out.push((a, b)),
        }
    }
    out
}
