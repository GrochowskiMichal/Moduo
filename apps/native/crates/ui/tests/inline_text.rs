//! NV-12 follow-up contract: a line of text with chips in it (a comment's references,
//! `CommentBody`) wraps as one run, the way the browser wraps an inline chip: a word that fits
//! without its trailing space stays on the line (the space hangs), a chip never breaks inside,
//! `\n` breaks as written. Rune may break between a pill and the punctuation after it (the
//! browser keeps them glued); that one gap is accepted and not asserted.

use moduo_ui::icon::IconName;
use moduo_ui::primitives::{Inline, InlineText};
use moduo_ui::rune::{self, Cx, El, Env, Runtime};

#[derive(Default)]
struct State {
    /// Widths measured on the first frame: "aaa bbb", and "aaa [x y])".
    words: f32,
    chip: f32,
}

fn chip_run(tail: &str) -> Vec<Inline> {
    vec![
        Inline::text("aaa "),
        Inline::chip(IconName::Lock, "x y"),
        Inline::text(tail),
    ]
}

fn boxed(key: &str, width: f32, pieces: Vec<Inline>) -> El {
    rune::col()
        .w(width)
        .child(InlineText::new(pieces).key(key).build())
}

fn view(s: &State, _: &mut Cx<State>) -> El {
    let mut col = rune::col()
        .items_start()
        .child(
            InlineText::new(vec![Inline::text("aaa bbb")])
                .key("m-words")
                .build(),
        )
        .child(InlineText::new(chip_run("")).key("m-chip").build())
        .child(
            InlineText::new(vec![Inline::text("one")])
                .key("m-one")
                .build(),
        )
        .child(boxed("breaks", 1000.0, vec![Inline::text("one\ntwo")]));
    if s.words > 0.0 {
        col = col
            .child(boxed("words", s.words, vec![Inline::text("aaa bbb ccc")]))
            .child(boxed("fits", s.chip, chip_run(") bbb")))
            .child(boxed("short", s.chip - 1.0, chip_run(") bbb")));
    }
    col
}

fn rect(rt: &Runtime<State>, key: &str) -> [f32; 4] {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key))
        .unwrap_or_else(|| panic!("no {key}"))
        .rect
}

fn mount() -> Runtime<State> {
    let mut rt = Runtime::new(State::default(), view, (1200.0, 800.0), Env::new(true, 2.0));
    rt.frame(0.0);
    let (words, chip) = (rect(&rt, "m-words")[2], rect(&rt, "m-chip")[2]);
    rt.update(|s, _| {
        s.words = words;
        s.chip = chip;
    });
    rt.frame(0.0);
    rt
}

#[test]
fn a_word_that_fits_without_its_space_stays_on_the_line() {
    let rt = mount();
    let line = rect(&rt, "m-one")[3];
    assert_eq!(rect(&rt, "words")[3], line * 2.0, "aaa bbb / ccc");
}

#[test]
fn a_chip_wraps_inline_and_whole() {
    let rt = mount();
    let one = rect(&rt, "m-chip")[3];
    let fits = rect(&rt, "fits")[3];
    let short = rect(&rt, "short")[3];
    assert!(fits > one, "aaa [x y] / ) bbb: two lines ({fits} vs {one})");
    // One point short: the chip goes down whole rather than breaking inside.
    assert!(
        short > fits,
        "aaa / [x y]) bbb: more lines ({short} vs {fits})"
    );
}

#[test]
fn line_breaks_as_written_stay() {
    let rt = mount();
    assert_eq!(rect(&rt, "breaks")[3], rect(&rt, "m-one")[3] * 2.0);
}

#[test]
fn the_run_is_one_string_with_chip_ranges() {
    let t = InlineText::new(chip_run(")"));
    let (s, chips) = t.layout();
    assert_eq!(s, "aaa x y)");
    assert_eq!(chips.len(), 1);
    assert_eq!(&s[chips[0].0.clone()], "x y");
}
