//! The text sheet: every type role on the canvas, one line each, at fixed places. The parity
//! calibration (NV-4, `bun run parity --calibrate`) draws the same lines in Chromium at the same
//! places (`scripts/parity/calibrate.ts` holds the twin of [`LINES`]); what still differs
//! between the two pictures is the engines' text rendering, the diff budget's noise floor.

use moduo_tokens::Token;
use moduo_ui::gpui::{div, prelude::*, px, AnyElement, App, Window};
use moduo_ui::text::{self, TextRole};
use moduo_ui::theme;

use crate::Page;

/// The words each role is drawn with.
pub const SAMPLES: [&str; 3] = [
    "Redesign the pricing page",
    "Oct 7 · late  Tomorrow  Mon 14",
    "Inbox  Focus  Upcoming  My tasks 25",
];

/// The roles, in the sheet's order, with the names the calibration's web twin uses.
pub const ROLES: [(&str, TextRole); 4] = [
    ("body", TextRole::Body),
    ("chrome", TextRole::Chrome),
    ("mono", TextRole::Mono),
    ("heading", TextRole::Heading),
];

/// Where the first line starts and how far apart lines are (logical px).
pub const LEFT: f32 = 40.; // design-literal: the calibration sheet's fixed geometry, mirrored in calibrate.ts
pub const TOP: f32 = 40.; // design-literal: the calibration sheet's fixed geometry
pub const STEP: f32 = 48.; // design-literal: the calibration sheet's fixed geometry

/// Every line: its role and words, at (LEFT, TOP + n × STEP).
pub fn lines() -> Vec<(TextRole, &'static str)> {
    ROLES
        .iter()
        .flat_map(|(_, role)| SAMPLES.iter().map(move |s| (*role, *s)))
        .collect()
}

/// The sheet itself, filling its parent.
pub fn sheet(cx: &App) -> AnyElement {
    let mut root = div()
        .relative()
        .size_full()
        .bg(theme::color(cx, Token::Background))
        .text_color(theme::color(cx, Token::Foreground));
    for (n, (role, words)) in lines().into_iter().enumerate() {
        root = root.child(text::styled(
            div()
                .absolute()
                .left(px(LEFT))
                .top(px(TOP + n as f32 * STEP))
                .whitespace_nowrap()
                .child(words),
            role,
            cx,
        ));
    }
    root.into_any_element()
}

pub struct TextSheetPage;

impl Page for TextSheetPage {
    fn name(&self) -> &'static str {
        "Text sheet"
    }

    fn render(&self, _: &mut Window, cx: &mut App) -> AnyElement {
        div()
            .relative()
            .h(px(TOP * 2. + STEP * lines().len() as f32))
            .child(sheet(cx))
            .into_any_element()
    }
}
