//! Position keys (`helpers.ts` :25-206): base-36 digit strings compared bytewise, each read as the
//! fraction 0.<digits>. Fresh keys are ten digits wide and 2^20 apart; when two neighbours have no
//! integer room left, precision grows by appending digits, so a gap never runs out.
//!
//! The trap: the web app and this one write the same `tasks.position` column (and the server's
//! `tasks_queue__key` mints queue keys the same way), so every key here must be byte-identical to
//! TypeScript's for the same inputs. That includes its quirks: only a clean ten-digit key takes the
//! integer path (a longer one decodes past float precision there), and a midpoint never ends in
//! a zero digit.

use moduo_contracts::model::{Bucket, Task, TaskQueueEntry};

/// Digits in a fresh key.
pub const POS_WIDTH: usize = 10;
/// Integer room between two fresh keys.
pub const POS_STEP: u64 = 1 << 20;
const ALPHABET: &[u8; 36] = b"0123456789abcdefghijklmnopqrstuvwxyz";
/// "i": a non-zero middle digit.
const MID_DIGIT: char = 'i';

/// Something placed in a position order: a task, a project, a queue row.
pub trait Positioned {
    fn id(&self) -> &str;
    fn position(&self) -> &str;
}

impl Positioned for Task {
    fn id(&self) -> &str {
        &self.id
    }
    fn position(&self) -> &str {
        &self.position
    }
}

/// A shared row reads as the row.
impl<T: Positioned + ?Sized> Positioned for std::sync::Arc<T> {
    fn id(&self) -> &str {
        (**self).id()
    }
    fn position(&self) -> &str {
        (**self).position()
    }
}

/// A borrowed row reads as the row.
impl<T: Positioned + ?Sized> Positioned for &T {
    fn id(&self) -> &str {
        (**self).id()
    }
    fn position(&self) -> &str {
        (**self).position()
    }
}

impl Positioned for Bucket {
    fn id(&self) -> &str {
        &self.id
    }
    fn position(&self) -> &str {
        &self.position
    }
}

impl Positioned for TaskQueueEntry {
    fn id(&self) -> &str {
        &self.id
    }
    fn position(&self) -> &str {
        &self.position
    }
}

/// An id at a position, for orders that aren't rows (and tests).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Placed {
    pub id: String,
    pub position: String,
}

impl Placed {
    pub fn new(id: &str, position: &str) -> Self {
        Placed {
            id: id.into(),
            position: position.into(),
        }
    }
}

impl Positioned for Placed {
    fn id(&self) -> &str {
        &self.id
    }
    fn position(&self) -> &str {
        &self.position
    }
}

/// `encodePos`: base 36, zero-padded to the width.
fn encode(n: u64) -> String {
    let mut digits = Vec::new();
    let mut n = n;
    loop {
        digits.push(ALPHABET[(n % 36) as usize]);
        n /= 36;
        if n == 0 {
            break;
        }
    }
    while digits.len() < POS_WIDTH {
        digits.push(b'0');
    }
    digits.reverse();
    String::from_utf8(digits).unwrap_or_default()
}

/// `decodePos`: `parseInt(s, 36)`, which reads the leading base-36 digits (either case) and
/// stops at the first other character; nothing readable is 0. Only called on ten-character keys,
/// which stay under 2^53, so integer math matches JavaScript's doubles.
fn decode(s: &str) -> u64 {
    let s = s.trim_start();
    let mut n: u64 = 0;
    for ch in s.chars() {
        match ch.to_digit(36) {
            Some(d) => n = n.saturating_mul(36).saturating_add(u64::from(d)),
            None => break,
        }
    }
    n
}

/// A digit's index in the alphabet, -1 for any other character (`indexOf`).
fn digit(ch: char) -> i32 {
    ALPHABET
        .iter()
        .position(|&b| char::from(b) == ch)
        .map_or(-1, |i| i as i32)
}

fn alphabet_char(i: i32) -> char {
    usize::try_from(i)
        .ok()
        .and_then(|i| ALPHABET.get(i))
        .map_or('0', |&b| char::from(b))
}

/// `midpointFraction`: digits strictly between the fractions `lo` ("" = 0) and `hi` (None = 1).
fn midpoint_fraction(lo: &[char], hi: Option<&[char]>) -> String {
    if let Some(hi) = hi {
        let mut n = 0;
        while n < hi.len() && lo.get(n).copied().unwrap_or('0') == hi[n] {
            n += 1;
        }
        if n > 0 {
            let tail = &hi[n..];
            let lo_rest = if n < lo.len() { &lo[n..] } else { &[][..] };
            let mut out: String = hi[..n].iter().collect();
            out.push_str(&midpoint_fraction(
                lo_rest,
                if tail.is_empty() { None } else { Some(tail) },
            ));
            return out;
        }
    }
    let digit_lo = lo.first().map_or(0, |&c| digit(c));
    let digit_hi = match hi {
        Some(h) if !h.is_empty() => digit(h[0]),
        _ => ALPHABET.len() as i32,
    };
    if digit_hi - digit_lo > 1 {
        // Math.round of a half rounds up.
        return alphabet_char((digit_lo + digit_hi + 1).div_euclid(2)).to_string();
    }
    if let Some(h) = hi {
        if h.len() > 1 {
            return h[0].to_string();
        }
    }
    let mut out = alphabet_char(digit_lo).to_string();
    let rest = if lo.is_empty() { &[][..] } else { &lo[1..] };
    out.push_str(&midpoint_fraction(rest, None));
    out
}

fn chars(s: &str) -> Vec<char> {
    s.chars().collect()
}

fn max_key<'a>(existing: impl IntoIterator<Item = &'a str>) -> &'a str {
    existing
        .into_iter()
        .fold("", |m, p| if p > m { p } else { m })
}

/// A key after every existing one (`endPosition`). A key that isn't ten digits wide gets a
/// middle digit appended, which sorts strictly after it.
pub fn end_position<'a>(existing: impl IntoIterator<Item = &'a str>) -> String {
    let max = max_key(existing);
    if max.is_empty() {
        return encode(POS_STEP);
    }
    if max.chars().count() == POS_WIDTH {
        return encode(decode(max) + POS_STEP);
    }
    format!("{max}{MID_DIGIT}")
}

/// `count` keys in order, all after every key in `existing` (`positionsAfter`).
pub fn positions_after(count: i64, existing: &[&str]) -> Vec<String> {
    let n = usize::try_from(count).unwrap_or(0);
    if n == 0 {
        return Vec::new();
    }
    let max = max_key(existing.iter().copied());
    let base = if max.is_empty() {
        Some(0)
    } else if max.chars().count() == POS_WIDTH {
        Some(decode(max))
    } else {
        None
    };
    match base {
        Some(base) => (1..=n as u64)
            .map(|i| encode(base + POS_STEP * i))
            .collect(),
        None => {
            let mut prefix = max.to_string();
            (0..n)
                .map(|_| {
                    prefix.push(MID_DIGIT);
                    prefix.clone()
                })
                .collect()
        }
    }
}

/// `count` keys in order, all before `first`, split evenly (`positionsBefore`).
pub fn positions_before(count: i64, first: Option<&str>) -> Vec<String> {
    let n = usize::try_from(count).unwrap_or(0);
    if n == 0 {
        return Vec::new();
    }
    let Some(first) = first else {
        return positions_after(n as i64, &[]);
    };
    fn fill(lo: Option<&str>, hi: &str, k: usize, out: &mut Vec<String>) {
        if k == 0 {
            return;
        }
        let mid = between_positions(lo, Some(hi));
        let left = (k - 1) / 2;
        fill(lo, &mid, left, out);
        out.push(mid.clone());
        fill(Some(&mid), hi, k - 1 - left, out);
    }
    let mut out = Vec::with_capacity(n);
    fill(None, first, n, &mut out);
    out
}

/// A key strictly between `a` and `b`, either open (`betweenPositions`).
pub fn between_positions(a: Option<&str>, b: Option<&str>) -> String {
    let width = |s: &str| s.chars().count();
    match (a, b) {
        (None, None) => encode(POS_STEP),
        (None, Some(b)) => {
            if width(b) == POS_WIDTH {
                let hi = decode(b);
                if hi > 1 {
                    return encode(hi / 2);
                }
            }
            midpoint_fraction(&[], Some(&chars(b)))
        }
        (Some(a), None) => {
            if width(a) == POS_WIDTH {
                return encode(decode(a) + POS_STEP);
            }
            format!("{a}{MID_DIGIT}")
        }
        (Some(a), Some(b)) => {
            if a >= b {
                return format!("{a}{MID_DIGIT}");
            }
            if width(a) == POS_WIDTH && width(b) == POS_WIDTH {
                let (lo, hi) = (decode(a), decode(b));
                if hi > lo && hi - lo > 1 {
                    return encode((lo + hi) / 2);
                }
            }
            midpoint_fraction(&chars(a), Some(&chars(b)))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Keys read off the TypeScript functions (`helpers.ts`) for the same inputs: byte for byte.
    #[test]
    fn matches_typescript_byte_for_byte() {
        let e0 = end_position([]);
        assert_eq!(e0, "000000mh34");
        assert_eq!(end_position([e0.as_str()]), "0000018y68");
        assert_eq!(end_position(["5000000000000000"]), "5000000000000000i");
        assert_eq!(between_positions(None, None), "000000mh34");
        assert_eq!(between_positions(None, Some(&e0)), "000000b8jk");
        assert_eq!(between_positions(Some(&e0), None), "0000018y68");
        assert_eq!(
            between_positions(Some(&e0), Some("0000018y68")),
            "000000xpmo"
        );
        let mut hi = "0000018y68".to_string();
        let chain: Vec<String> = (0..45)
            .map(|_| {
                hi = between_positions(Some(&e0), Some(&hi));
                hi.clone()
            })
            .collect();
        let want = [
            "000000xpmo",
            "000000s3cw",
            "000000pa80",
            "000000nvnk",
            "000000n6dc",
            "000000mtq8",
            "000000mneo",
            "000000mk8w",
            "000000mio0",
            "000000mhvk",
            "000000mhhc",
            "000000mha8",
            "000000mh6o",
            "000000mh4w",
            "000000mh40",
            "000000mh3k",
            "000000mh3c",
            "000000mh38",
            "000000mh36",
            "000000mh35",
            "000000mh34i",
            "000000mh349",
            "000000mh345",
            "000000mh343",
            "000000mh342",
            "000000mh341",
            "000000mh340i",
            "000000mh3409",
            "000000mh3405",
            "000000mh3403",
            "000000mh3402",
            "000000mh3401",
            "000000mh3400i",
            "000000mh34009",
            "000000mh34005",
            "000000mh34003",
            "000000mh34002",
            "000000mh34001",
            "000000mh34000i",
            "000000mh340009",
            "000000mh340005",
            "000000mh340003",
            "000000mh340002",
            "000000mh340001",
            "000000mh340000i",
        ];
        assert_eq!(chain, want);
        assert_eq!(between_positions(Some("a"), Some("b")), "ai");
        assert_eq!(between_positions(Some("az"), Some("b")), "azi");
        assert_eq!(between_positions(None, Some("0000000001")), "0000000000i");
        assert_eq!(between_positions(None, Some("0")), "0i");
        assert_eq!(between_positions(Some(&e0), Some(&e0)), "000000mh34i");
        assert_eq!(
            between_positions(Some("5000000000000000"), Some("5000000000000000i")),
            "50000000000000009"
        );
        assert_eq!(
            positions_after(3, &["5000000000000000"]),
            [
                "5000000000000000i",
                "5000000000000000ii",
                "5000000000000000iii"
            ]
        );
        assert_eq!(
            positions_after(3, &[e0.as_str()]),
            ["0000018y68", "000001vf9c", "000002hwcg"]
        );
        assert_eq!(
            positions_before(5, Some(&e0)),
            [
                "0000005m9s",
                "0000008feo",
                "000000b8jk",
                "000000gutc",
                "000000jny8"
            ]
        );
        assert_eq!(positions_before(4, Some("1")), ["09", "0i", "0r", "0w"]);
        assert_eq!(
            between_positions(Some("0000000010"), Some("0000000011")),
            "0000000010i"
        );
        assert_eq!(
            between_positions(Some("0000000010i"), Some("0000000011")),
            "0000000010r"
        );
    }
}
