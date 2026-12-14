//! A CSV reader for the importers (`csv.ts`): RFC 4180 with the habits of real exports — a
//! byte-order mark, CRLF or LF, quoted fields that hold commas, doubled quotes and line breaks,
//! trailing blank lines, and the same header written more than once (Jira's "Labels", "Comment").
//! Header names are matched without case or surrounding spaces; every column is kept.

use std::collections::{HashMap, HashSet};

#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct CsvTable {
    /// The header row, as written (trimmed).
    pub header: Vec<String>,
    /// Every data row, padded or cut to the header's width.
    pub rows: Vec<Vec<String>>,
}

/// Split CSV text into rows of fields. A blank line is dropped.
pub fn parse_csv_rows(text: &str) -> Vec<Vec<String>> {
    let src = text.strip_prefix('\u{feff}').unwrap_or(text);
    let chars: Vec<char> = src.chars().collect();
    let mut rows = Vec::new();
    let mut row: Vec<String> = Vec::new();
    let mut field = String::new();
    let mut quoted = false;
    let mut i = 0;
    let end_row = |row: &mut Vec<String>, field: &mut String, rows: &mut Vec<Vec<String>>| {
        row.push(std::mem::take(field));
        // A line with one empty field is a blank line.
        if !(row.len() == 1 && row[0].is_empty()) {
            rows.push(std::mem::take(row));
        }
        row.clear();
    };
    while i < chars.len() {
        let c = chars[i];
        if quoted {
            if c == '"' {
                if chars.get(i + 1) == Some(&'"') {
                    field.push('"');
                    i += 2;
                    continue;
                }
                quoted = false;
                i += 1;
                continue;
            }
            field.push(c);
            i += 1;
            continue;
        }
        if c == '"' && field.is_empty() {
            quoted = true;
            i += 1;
            continue;
        }
        if c == ',' {
            row.push(std::mem::take(&mut field));
            i += 1;
            continue;
        }
        if c == '\r' || c == '\n' {
            end_row(&mut row, &mut field, &mut rows);
            i += if c == '\r' && chars.get(i + 1) == Some(&'\n') {
                2
            } else {
                1
            };
            continue;
        }
        field.push(c);
        i += 1;
    }
    if !field.is_empty() || !row.is_empty() {
        end_row(&mut row, &mut field, &mut rows);
    }
    rows
}

/// Read a CSV file with a header row.
pub fn parse_csv(text: &str) -> CsvTable {
    let mut all = parse_csv_rows(text).into_iter();
    let header: Vec<String> = all
        .next()
        .unwrap_or_default()
        .iter()
        .map(|h| h.trim().to_string())
        .collect();
    let rows = all
        .map(|mut r| {
            r.resize(header.len(), String::new());
            r
        })
        .collect();
    CsvTable { header, rows }
}

fn norm(name: &str) -> String {
    name.trim().to_lowercase()
}

/// Reads a table's rows by header name (any case).
pub struct CsvColumns {
    at: HashMap<String, Vec<usize>>,
}

impl CsvColumns {
    pub fn new(header: &[String]) -> Self {
        let mut at: HashMap<String, Vec<usize>> = HashMap::new();
        for (i, h) in header.iter().enumerate() {
            at.entry(norm(h)).or_default().push(i);
        }
        Self { at }
    }

    /// Whether the header has this column.
    pub fn has(&self, name: &str) -> bool {
        self.at.contains_key(&norm(name))
    }

    /// The first column of that name in a row, trimmed ("" when absent).
    pub fn get<'a>(&self, row: &'a [String], name: &str) -> &'a str {
        self.at
            .get(&norm(name))
            .and_then(|v| v.first())
            .and_then(|&i| row.get(i))
            .map_or("", |s| s.trim())
    }

    /// Every non-empty value of the columns of that name (Jira's repeats).
    pub fn all(&self, row: &[String], name: &str) -> Vec<String> {
        self.at
            .get(&norm(name))
            .map(|v| {
                v.iter()
                    .filter_map(|&i| row.get(i))
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .collect()
            })
            .unwrap_or_default()
    }
}

/// Whether a header carries all these columns (any case).
pub fn header_has(header: &[String], names: &[&str]) -> bool {
    let set: HashSet<String> = header.iter().map(|h| norm(h)).collect();
    names.iter().all(|n| set.contains(&norm(n)))
}
