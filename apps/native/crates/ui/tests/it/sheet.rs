//! NF-14 Sheet: slides in from each of four sides; under reduced motion it only fades.

use crate::overlay_support;

use moduo_tokens::Appearance;
use moduo_ui::primitives::{root, sheet_entrance, Button, Overlays, Sheet, SheetSide};
use moduo_ui::rune::{self, Cx, El, Env, Key, Runtime};
use moduo_ui::theme;
use overlay_support::*;

#[derive(Default)]
struct App {
    open: Option<SheetSide>,
}

const SIDES: [(&str, SheetSide); 4] = [
    ("top", SheetSide::Top),
    ("right", SheetSide::Right),
    ("bottom", SheetSide::Bottom),
    ("left", SheetSide::Left),
];

fn view(s: &App, cx: &mut Cx<App>) -> El {
    let mut ov = Overlays::new(cx);
    let mut row = rune::row().gap(8.0);
    for (id, side) in SIDES {
        row = row.child(
            Button::new(id)
                .key(id)
                .on_press(move |s: &mut App| s.open = Some(side))
                .build(),
        );
        if s.open == Some(side) {
            Sheet::new(format!("sheet-{id}"), side)
                .title("Details")
                .content(rune::text("Body"))
                .on_close(|s: &mut App| s.open = None)
                .build(&mut ov);
        }
    }
    root(rune::col().child(row), ov)
}

#[test]
fn slides_from_each_of_four_sides_and_fades_under_reduced_motion() {
    // With motion on, each side slides in from its own edge.
    for side in SheetSide::ALL {
        let e = sheet_entrance(side);
        assert!(!e.movement.is_zero(), "{side:?} slides");
        assert_eq!(e.from, Some(side), "{side:?} slides from its own edge");
    }

    // Each sheet sits against its edge.
    let mut rt = Runtime::new(App::default(), view, (1024.0, 700.0), Env::new(true, 2.0));
    settle(&mut rt);
    for (id, _) in SIDES {
        click(&mut rt, id);
        let sheet = format!("sheet-{id}");
        let [x, y, w, h] = rect(&rt, &sheet);
        let edge = match id {
            "top" => y.abs(),
            "right" => (x + w - 1024.0).abs(),
            "bottom" => (y + h - 700.0).abs(),
            _ => x.abs(),
        };
        assert!(
            edge <= 1.0,
            "{id} sheet {:?} is not against its edge",
            [x, y, w, h]
        );
        key(&mut rt, Key::Escape);
        assert!(!is_open(&rt, &sheet), "Esc closes the {id} sheet");
    }

    // Reduced motion: no slide, only the fade.
    theme::set_appearance(Appearance::default().with("motion", "reduced"));
    for side in SheetSide::ALL {
        let e = sheet_entrance(side);
        assert!(
            e.movement.is_zero() && e.from.is_none(),
            "{side:?} does not move"
        );
        assert!(!e.fade.is_zero(), "{side:?} still fades");
    }
}
