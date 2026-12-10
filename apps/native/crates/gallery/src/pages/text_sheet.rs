//! The text sheet: every type role, one line each, over the same words. It was the native half
//! of the GPUI parity calibration (NV-4); on Rune, `--snap --scene text-sheet` is its picture.

use moduo_ui::primitives::Overlays;
use moduo_ui::rune::El;
use moduo_ui::{text, TextRole};

use crate::parts::{block, stack};
use crate::Gallery;

/// The words each role is drawn with.
pub const SAMPLES: [&str; 3] = [
    "Redesign the pricing page",
    "Oct 7 · late  Tomorrow  Mon 14",
    "Inbox  Focus  Upcoming  My tasks 25",
];

/// The roles, in the sheet's order, with the names the calibration's web twin uses.
pub const ROLES: [(&str, TextRole); 5] = [
    ("body", TextRole::Body),
    ("chrome", TextRole::Chrome),
    ("mono", TextRole::Mono),
    ("heading", TextRole::Heading),
    ("eyebrow", TextRole::Eyebrow),
];

pub fn view(_: &Gallery, _: &mut Overlays) -> El {
    let mut sheet = stack();
    for (name, role) in ROLES {
        let mut lines = stack();
        for (i, words) in SAMPLES.iter().enumerate() {
            lines = lines.child(text::role_text(role, *words).key(format!("sheet-{name}-{i}")));
        }
        sheet = sheet.child(block(name, lines));
    }
    sheet
}
