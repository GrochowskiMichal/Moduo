//! A pasted list in the capture title (`paste-list.ts`, tasks-v3 §10, AC10.8). Two or more lines
//! offer "Create n tasks?":
//! - blank lines are ignored;
//! - bullets (`-`, `*`, `•`, `+`, `–`), numbers (`1.`, `1)`) and `[ ]` boxes are stripped;
//!   `[x]` lines are done already, so they're skipped and counted;
//! - an indented line is a subtask of the line above; deeper levels flatten to one;
//! - at most 500 tasks, parents and subtasks together; the rest is counted.

/// The most tasks one paste makes.
pub const PASTE_CAP: usize = 500;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PastedItem {
    pub title: String,
    pub children: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PastedList {
    /// The tasks to make, in order, each with its subtasks.
    pub items: Vec<PastedItem>,
    /// How many tasks that is (parents and subtasks).
    pub count: usize,
    /// Lines checked off already (`[x]`), skipped.
    pub skipped_done: usize,
    /// Tasks past the cap, not made.
    pub over_cap: usize,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct KeptAsOne {
    pub title: String,
    pub description: String,
}

fn lines(text: &str) -> impl Iterator<Item = &str> {
    text.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l))
}

/// Leading whitespace as a width: a tab counts as four spaces.
fn indent_of(line: &str) -> usize {
    line.chars()
        .take_while(|&c| c == ' ' || c == '\t')
        .map(|c| if c == '\t' { 4 } else { 1 })
        .sum()
}

/// A bullet or number and the whitespace after it, at the start.
fn strip_bullet(s: &str) -> &str {
    let after = if let Some(c) = s
        .chars()
        .next()
        .filter(|c| matches!(c, '-' | '*' | '•' | '+' | '–'))
    {
        &s[c.len_utf8()..]
    } else {
        let digits = s.bytes().take_while(u8::is_ascii_digit).count();
        if !(1..=3).contains(&digits) || !matches!(s.as_bytes().get(digits), Some(b'.' | b')')) {
            return s;
        }
        &s[digits + 1..]
    };
    let rest = after.trim_start();
    if rest.len() == after.len() {
        s
    } else {
        rest
    }
}

/// The words of one line, and whether it's done already (`[x]`).
fn clean_line(line: &str) -> (String, bool) {
    let text = strip_bullet(line.trim());
    let b = text.as_bytes();
    if b.len() >= 3 && b[0] == b'[' && b[2] == b']' && matches!(b[1], b' ' | b'x' | b'X') {
        let rest = text[3..].trim();
        return (rest.to_string(), b[1] != b' ');
    }
    (text.trim().to_string(), false)
}

/// Does this paste hold a list (two or more lines with words)?
pub fn is_pasted_list(text: &str) -> bool {
    lines(text).filter(|l| !l.trim().is_empty()).count() >= 2
}

/// Read a pasted list.
pub fn parse_pasted_list(text: &str, cap: usize) -> PastedList {
    let mut items: Vec<PastedItem> = Vec::new();
    let (mut skipped_done, mut over_cap, mut count) = (0, 0, 0);
    // The indent of the top level: the first line's, or less when a later line sits further left.
    let mut base: Option<usize> = None;
    // Whether subtasks attach to the last item; false after a done or dropped parent.
    let mut current = false;
    for line in lines(text).filter(|l| !l.trim().is_empty()) {
        let indent = indent_of(line);
        let (words, done) = clean_line(line);
        let top = base.is_none_or(|b| indent <= b);
        if top {
            base = Some(indent);
        }
        if done {
            skipped_done += 1;
            if top {
                current = false;
            }
            continue;
        }
        if words.is_empty() {
            continue;
        }
        if count >= cap {
            // Past the cap; a dropped line's subtasks go with it.
            if top {
                current = false;
            }
            over_cap += 1;
            continue;
        }
        if top || !current {
            current = top;
            items.push(PastedItem {
                title: words,
                children: Vec::new(),
            });
            count += 1;
            continue;
        }
        if let Some(last) = items.last_mut() {
            last.children.push(words);
        }
        count += 1;
    }
    PastedList {
        items,
        count,
        skipped_done,
        over_cap,
    }
}

/// "Keep as one": the first line is the title, the rest goes to the description.
pub fn keep_as_one(text: &str) -> KeptAsOne {
    let all: Vec<&str> = lines(text).collect();
    let Some(first) = all.iter().position(|l| !l.trim().is_empty()) else {
        return KeptAsOne {
            title: String::new(),
            description: String::new(),
        };
    };
    KeptAsOne {
        title: clean_line(all[first]).0,
        description: all[first + 1..].join("\n").trim().to_string(),
    }
}
