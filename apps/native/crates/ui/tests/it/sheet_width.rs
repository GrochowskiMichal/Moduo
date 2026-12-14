//! NV-17 contract (the trap): React's sheets are `sm:max-w-sm` (384 px) by default, and the time
//! report widens its own to `sm:max-w-2xl` (672 px). The native Sheet takes its width from a token,
//! so a wide sheet is the same Sheet, never a dialog in its place.

use crate::overlay_support;

use moduo_tokens::Token;
use moduo_ui::primitives::{root, Button, Overlays, Sheet, SheetSide};
use moduo_ui::rune::{self, Cx, El, Env, Key, Runtime};
use moduo_ui::theme;
use overlay_support::*;

#[derive(Default)]
struct App {
    narrow: bool,
    wide: bool,
}

fn view(s: &App, cx: &mut Cx<App>) -> El {
    let mut ov = Overlays::new(cx);
    if s.narrow {
        Sheet::new("sheet-narrow", SheetSide::Right)
            .title("Details")
            .content(rune::text("Body"))
            .on_close(|s: &mut App| s.narrow = false)
            .build(&mut ov);
    }
    if s.wide {
        Sheet::new("sheet-wide", SheetSide::Right)
            .width(Token::SheetWLg)
            .content(rune::text("Body"))
            .on_close(|s: &mut App| s.wide = false)
            .build(&mut ov);
    }
    let row = rune::row()
        .gap(8.0)
        .child(
            Button::new("narrow")
                .key("narrow")
                .on_press(|s: &mut App| s.narrow = true)
                .build(),
        )
        .child(
            Button::new("wide")
                .key("wide")
                .on_press(|s: &mut App| s.wide = true)
                .build(),
        );
    root(rune::col().child(row), ov)
}

#[test]
fn the_sheet_width_comes_from_a_token() {
    assert_eq!(theme::px(Token::SheetW), 384.0, "--sheet-w is sm:max-w-sm");
    assert_eq!(
        theme::px(Token::SheetWLg),
        672.0,
        "--sheet-w-lg is sm:max-w-2xl"
    );

    let mut rt = Runtime::new(App::default(), view, (1280.0, 840.0), Env::new(true, 2.0));
    settle(&mut rt);

    click(&mut rt, "narrow");
    let [x, _, w, h] = rect(&rt, "sheet-narrow");
    assert!(
        (w - 384.0).abs() <= 0.5,
        "a sheet is 384 px by default: {w}"
    );
    assert!((x + w - 1280.0).abs() <= 1.0, "against the right edge: {x}");
    assert!((h - 840.0).abs() <= 1.0, "full height: {h}");
    key(&mut rt, Key::Escape);

    click(&mut rt, "wide");
    let [x, _, w, _] = rect(&rt, "sheet-wide");
    assert!((w - 672.0).abs() <= 0.5, "the wide sheet is 672 px: {w}");
    assert!((x + w - 1280.0).abs() <= 1.0, "against the right edge: {x}");
}
