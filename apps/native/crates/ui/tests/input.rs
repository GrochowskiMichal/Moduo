//! Text fields: Rune's editor does the typing, selection, clipboard, undo and input methods; the
//! field commits on Enter and blur, Esc restores; the number field steps and clamps; every
//! variant sits on its control rung.

use moduo_tokens::Token;
use moduo_ui::primitives::{
    FieldSize, FieldVariant, NumberInput, NumberInputState, TextField, TextFieldState,
};
use moduo_ui::rune::{self, Cx, El, Env, Ime, Key, KeyEvent, Mods, Runtime};
use moduo_ui::theme;

#[derive(Default)]
struct Form {
    field: TextFieldState,
    events: Vec<String>,
}

fn form(s: &Form, _: &mut Cx<Form>) -> El {
    rune::col()
        .child(
            rune::el().w(256.0).child(
                // design-literal: test layout (w-64)
                TextField::new("name", &s.field, |s: &mut Form| &mut s.field)
                    .on_change(|s: &mut Form, t| s.events.push(format!("change:{t}")))
                    .on_commit(|s: &mut Form, t| s.events.push(format!("commit:{t}")))
                    .on_cancel(|s: &mut Form| s.events.push("cancel".into()))
                    .on_blur(|s: &mut Form, t| s.events.push(format!("blur:{t}")))
                    .build(),
            ),
        )
        .child(
            rune::el()
                .key("elsewhere")
                .size(32.0, 32.0) // design-literal: test box
                .focusable(true),
        )
}

fn mount() -> Runtime<Form> {
    let state = Form {
        field: TextFieldState::new("a"),
        events: Vec::new(),
    };
    let mut rt = Runtime::new(state, form, (400.0, 300.0), Env::new(true, 2.0));
    rt.set_full_keyboard_access(true);
    rt.frame(0.0);
    rt
}

fn key<S>(rt: &mut Runtime<S>, key: Key) {
    rt.key(KeyEvent {
        key,
        mods: Mods::default(),
    });
    rt.frame(1.0 / 60.0);
}

fn cmd<S>(rt: &mut Runtime<S>, c: char) {
    rt.key(KeyEvent {
        key: Key::Command(c),
        mods: Mods {
            cmd: true,
            logo: cfg!(target_os = "macos"),
            ctrl: !cfg!(target_os = "macos"),
            ..Mods::default()
        },
    });
    rt.frame(1.0 / 60.0);
}

fn type_text<S>(rt: &mut Runtime<S>, t: &str) {
    key(rt, Key::Text(t.into()));
}

fn click<S>(rt: &mut Runtime<S>, k: &str) {
    rt.click(k);
    rt.frame(1.0 / 60.0);
}

#[test]
fn type_select_copy_paste_undo() {
    let mut rt = mount();
    let clipboard = rune::clipboard::memory();
    rt.use_clipboard(&clipboard);
    click(&mut rt, "name");
    cmd(&mut rt, 'a');
    type_text(&mut rt, "hello");
    cmd(&mut rt, 'a');
    cmd(&mut rt, 'c');
    key(&mut rt, Key::Right);
    cmd(&mut rt, 'v');
    rt.frame(0.0);
    assert_eq!(rt.state.field.value(), "hellohello");
    assert_eq!(
        clipboard.text().as_deref().map(String::as_str),
        Some("hello")
    );
    cmd(&mut rt, 'z');
    assert_eq!(rt.state.field.value(), "hello");
    assert!(
        rt.state.events.contains(&"change:hello".to_string()),
        "{:?}",
        rt.state.events
    );
}

#[test]
fn marked_text_commits_once() {
    let mut rt = mount();
    click(&mut rt, "name");
    cmd(&mut rt, 'a');
    rt.ime(Ime::Preedit("ż".into(), Some((0, 2)), Vec::new()));
    rt.frame(0.0);
    assert!(
        rt.state.field.edit.is_composing(),
        "the composition is marked"
    );
    rt.ime(Ime::Commit("ż".into()));
    rt.frame(0.0);
    assert!(!rt.state.field.edit.is_composing());
    assert_eq!(rt.state.field.value(), "ż");
}

#[test]
fn blur_and_enter_commit_esc_restores() {
    let mut rt = mount();
    click(&mut rt, "name");
    key(&mut rt, Key::End);
    type_text(&mut rt, "b");
    key(&mut rt, Key::Enter);
    type_text(&mut rt, "c");
    key(&mut rt, Key::Escape);
    assert_eq!(
        rt.state.field.value(),
        "ab",
        "Esc restores the last committed text"
    );
    let log = rt.state.events.clone();
    assert!(log.contains(&"commit:ab".to_string()), "{log:?}");
    assert!(log.contains(&"cancel".to_string()), "{log:?}");
    assert!(
        !log.iter().any(|e| e == "commit:abc"),
        "Esc must not commit: {log:?}"
    );

    key(&mut rt, Key::End);
    type_text(&mut rt, "d");
    // Focus moves to something else: the draft commits.
    click(&mut rt, "elsewhere");
    let log = rt.state.events.clone();
    assert!(log.contains(&"commit:abd".to_string()), "{log:?}");
    assert_eq!(log.last().map(String::as_str), Some("blur:abd"), "{log:?}");
    assert_eq!(rt.state.field.committed(), "abd");
}

#[derive(Default)]
struct Numbers {
    count: NumberInputState,
    last: Option<Option<i64>>,
}

fn numbers(s: &Numbers, _: &mut Cx<Numbers>) -> El {
    rune::el().w(256.0).child(
        // design-literal: test layout (w-64)
        NumberInput::new("count", &s.count, |s: &mut Numbers| &mut s.count)
            .range(0, 3)
            .step(1)
            .on_commit(|s: &mut Numbers, v| s.last = Some(v))
            .build(),
    )
}

#[test]
fn number_input_steps_with_arrows_and_clamps() {
    let state = Numbers {
        count: NumberInputState::new(Some(2)),
        last: None,
    };
    let mut rt = Runtime::new(state, numbers, (400.0, 200.0), Env::new(true, 2.0));
    rt.frame(0.0);
    click(&mut rt, "count");
    key(&mut rt, Key::Up);
    assert_eq!(rt.state.count.value(), Some(3));
    key(&mut rt, Key::Up);
    assert_eq!(rt.state.count.value(), Some(3), "clamped at the max");
    key(&mut rt, Key::Down);
    assert_eq!(rt.state.count.value(), Some(2));
    assert_eq!(rt.state.count.field.value(), "2");

    cmd(&mut rt, 'a');
    type_text(&mut rt, "x");
    key(&mut rt, Key::Enter);
    assert_eq!(
        rt.state.count.value(),
        Some(2),
        "text that is not a number reverts"
    );
    assert_eq!(rt.state.count.field.value(), "2");

    cmd(&mut rt, 'a');
    type_text(&mut rt, "9");
    key(&mut rt, Key::Enter);
    assert_eq!(rt.state.count.value(), Some(3), "a typed number is clamped");
    assert_eq!(rt.state.last, Some(Some(3)));
}

const VARIANTS: [(&str, FieldVariant); 3] = [
    ("filled", FieldVariant::Filled),
    ("ghost", FieldVariant::Ghost),
    ("bare", FieldVariant::Bare),
];
const SIZES: [(&str, FieldSize); 2] = [("sm", FieldSize::Sm), ("md", FieldSize::Md)];

struct Variants {
    fields: Vec<TextFieldState>,
}

fn variants(s: &Variants, _: &mut Cx<Variants>) -> El {
    let mut col = rune::col();
    let mut i = 0;
    for (v, variant) in VARIANTS {
        for (z, size) in SIZES {
            let at = i;
            col = col.child(
                rune::el().w(256.0).child(
                    // design-literal: test layout (w-64)
                    TextField::new(
                        format!("{v}-{z}"),
                        &s.fields[at],
                        move |s: &mut Variants| &mut s.fields[at],
                    )
                    .variant(variant)
                    .size(size)
                    .placeholder("Type")
                    .build(),
                ),
            );
            i += 1;
        }
    }
    col
}

#[test]
fn renders_every_variant_and_size() {
    let state = Variants {
        fields: vec![TextFieldState::default(); 6],
    };
    let mut rt = Runtime::new(state, variants, (400.0, 600.0), Env::new(true, 2.0));
    rt.frame(0.0);
    let (sm, md) = (theme::px(Token::CtrlHSm), theme::px(Token::CtrlH));
    let height = |k: &str| {
        rt.elements()
            .into_iter()
            .find(|e| e.key.as_deref() == Some(k))
            .unwrap_or_else(|| panic!("no {k}"))
            .rect[3]
    };
    for (v, _) in VARIANTS {
        assert_eq!(height(&format!("{v}-sm-shell")), sm, "{v} sm");
        assert_eq!(height(&format!("{v}-md-shell")), md, "{v} md");
    }
}
