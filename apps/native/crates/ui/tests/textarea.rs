//! A multi-line field grows with its content up to its cap, then scrolls; Return breaks a line
//! and ⌘Return commits.

use moduo_ui::primitives::{TextField, TextFieldState};
use moduo_ui::rune::{self, Cx, El, Env, Key, KeyEvent, Mods, Runtime};

#[derive(Default)]
struct Composer {
    field: TextFieldState,
    sent: Vec<String>,
}

fn view(s: &Composer, _: &mut Cx<Composer>) -> El {
    // Inside a column, so the box is as tall as the field and not the window.
    rune::col().child(
        rune::col().w(256.0).child(
            // design-literal: test layout (w-64)
            TextField::new("composer", &s.field, |s: &mut Composer| &mut s.field)
                .multi_line(1, 4)
                .on_submit(|s: &mut Composer, t| s.sent.push(t.to_string()))
                .build(),
        ),
    )
}

fn press(rt: &mut Runtime<Composer>, key: Key, mods: Mods) {
    rt.key(KeyEvent { key, mods });
    for _ in 0..30 {
        rt.frame(1.0 / 60.0);
    }
}

fn height(rt: &Runtime<Composer>) -> f32 {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some("composer-shell"))
        .unwrap()
        .rect[3]
}

#[test]
fn grows_with_its_content_up_to_the_cap() {
    let mut rt = Runtime::new(
        Composer::default(),
        view,
        (400.0, 600.0),
        Env::new(true, 2.0),
    );
    rt.frame(0.0);
    let one = height(&rt);
    rt.click("composer");
    rt.frame(0.0);
    let none = Mods::default();
    press(&mut rt, Key::Text("one".into()), none);
    for line in ["two", "three"] {
        press(&mut rt, Key::Enter, none);
        press(&mut rt, Key::Text(line.into()), none);
    }
    assert_eq!(rt.state.field.value(), "one\ntwo\nthree");
    let three = height(&rt);
    assert!(
        three > one,
        "three lines {three} are not taller than one {one}"
    );
    for line in ["four", "five", "six", "seven"] {
        press(&mut rt, Key::Enter, none);
        press(&mut rt, Key::Text(line.into()), none);
    }
    let capped = height(&rt);
    press(&mut rt, Key::Enter, none);
    press(&mut rt, Key::Text("eight".into()), none);
    assert_eq!(height(&rt), capped, "stops growing at four rows");
    assert!(rt.state.sent.is_empty(), "Return breaks a line");

    let primary = Mods {
        cmd: true,
        logo: cfg!(target_os = "macos"),
        ctrl: !cfg!(target_os = "macos"),
        ..Mods::default()
    };
    press(&mut rt, Key::Enter, primary);
    assert_eq!(rt.state.sent.len(), 1, "⌘Return commits");
    assert_eq!(rt.state.field.committed(), rt.state.field.value());
}
