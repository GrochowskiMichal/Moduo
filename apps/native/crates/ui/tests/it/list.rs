//! NF-17 list blocks. Row: selected is a tint and an inset ring, hover actions keep their space,
//! titles give way first, presses reach the owner. GroupHeader: the chevron turns and a press
//! folds. Drag visuals: every variant renders where it should.

use moduo_ui::primitives::{
    chevron_turn, drag_overlay_surface, insertion_line, nest_preview, row_detail, row_surface,
    sorted_note, GroupHeader, InsertionEdge, Row,
};
use moduo_ui::rune::{col, el, text, Cx, El, Env, Runtime};
use moduo_ui::{sp, theme, Token};

#[derive(Default)]
struct S {
    pressed: Vec<String>,
    double: usize,
    collapsed: bool,
}

fn a_row(id: &'static str, selected: bool) -> El {
    Row::new(id)
        .selected(selected)
        .title("Write the release notes for the native app")
        .meta(row_detail("3"))
        .column(row_detail("Oct 12"))
        .hover_actions(el().w(24.0).h(16.0))
        .on_press(move |s: &mut S| s.pressed.push(id.into()))
        .on_double_press(|s: &mut S| s.double += 1)
        .build()
}

fn view(s: &S, _: &mut Cx<S>) -> El {
    col()
        .child(col().w(600.0).child(a_row("plain", false)))
        .child(col().w(600.0).child(a_row("picked", true)))
        .child(col().w(220.0).child(a_row("narrow", false)))
        .child(
            col().w(400.0).child(
                GroupHeader::new("g", "Marketing launch")
                    .count("5")
                    .collapsed(s.collapsed)
                    .on_toggle(|s: &mut S| s.collapsed = !s.collapsed)
                    .build(),
            ),
        )
}

fn mount<V: Default + 'static>(view: fn(&V, &mut Cx<V>) -> El) -> Runtime<V> {
    let mut rt = Runtime::new(V::default(), view, (800.0, 600.0), Env::new(true, 2.0));
    settle(&mut rt);
    rt
}

fn settle<V: 'static>(rt: &mut Runtime<V>) {
    for _ in 0..20 {
        rt.frame(1.0 / 60.0);
    }
    rt.settle_all();
    rt.frame(1.0 / 60.0);
}

fn info<V: 'static>(rt: &Runtime<V>, key: &str) -> Option<moduo_ui::rune::runtime::ElementInfo> {
    rt.elements()
        .into_iter()
        .find(|e| !e.exiting && e.key.as_deref() == Some(key))
}

fn rect<V: 'static>(rt: &Runtime<V>, key: &str) -> [f32; 4] {
    info(rt, key)
        .unwrap_or_else(|| panic!("{key} is drawn"))
        .rect
}

#[test]
fn selected_is_a_tint_and_an_inset_ring_never_a_bar() {
    let rt = mount(view);
    let s = row_surface(true, false);
    assert_eq!(
        s.fill,
        Some(theme::c(Token::StateSelected)),
        "the selected fill is the tint"
    );
    assert!(
        s.ring.expect("a ring").inset,
        "the ring is inset: it moves nothing"
    );
    assert_eq!(row_surface(false, false).ring, None);
    assert_eq!(
        rect(&rt, "picked-title")[0],
        rect(&rt, "plain-title")[0],
        "selecting a row moves nothing"
    );
    assert!(
        info(&rt, "picked").unwrap().item_selected,
        "and it says it is selected"
    );
    assert!(!info(&rt, "plain").unwrap().item_selected);
}

#[test]
fn hover_actions_keep_their_space() {
    let mut rt = mount(view);
    let (title, actions) = (rect(&rt, "plain-title"), rect(&rt, "plain-actions"));
    assert!(actions[2] > 0.0, "the actions' slot is reserved at rest");
    let r = rect(&rt, "plain");
    rt.pointer_move(r[0] + 40.0, r[1] + r[3] / 2.0);
    settle(&mut rt);
    assert_eq!(rect(&rt, "plain-title"), title, "hovering shifts nothing");
    assert_eq!(rect(&rt, "plain-actions"), actions);
}

#[test]
fn titles_give_way_first_when_narrow() {
    let rt = mount(view);
    for part in ["meta", "columns"] {
        assert_eq!(
            rect(&rt, &format!("narrow-{part}"))[2],
            rect(&rt, &format!("plain-{part}"))[2],
            "{part} keeps its width in a narrow row"
        );
    }
    assert!(
        rect(&rt, "narrow-title")[2] < rect(&rt, "plain-title")[2],
        "the title is what gives way"
    );
    let row = rect(&rt, "narrow");
    let cols = rect(&rt, "narrow-columns");
    assert!(cols[0] + cols[2] <= row[0] + row[2], "nothing spills out");
    assert!(
        row[3] >= theme::px(Token::RowH),
        "a row is the density's row height"
    );
}

#[test]
fn a_press_selects_and_a_double_press_edits() {
    let mut rt = mount(view);
    rt.click("plain");
    settle(&mut rt);
    assert_eq!(rt.state.pressed, ["plain"]);
    let r = rect(&rt, "picked");
    let (x, y) = (r[0] + 40.0, r[1] + r[3] / 2.0);
    for _ in 0..2 {
        rt.pointer_down(x, y);
        rt.frame(1.0 / 60.0);
        rt.pointer_up(x, y);
        rt.frame(1.0 / 60.0);
    }
    settle(&mut rt);
    assert_eq!(rt.state.double, 1, "a double press");
    assert_eq!(
        rt.state.pressed,
        ["plain", "picked", "picked"],
        "after each press"
    );
}

#[test]
fn the_chevron_turns_a_press_folds() {
    let mut rt = mount(view);
    assert_eq!(info(&rt, "g-toggle").unwrap().expanded, Some(true));
    rt.click("g-toggle");
    settle(&mut rt);
    assert!(rt.state.collapsed, "a press folds the group");
    assert_eq!(
        info(&rt, "g-toggle").unwrap().expanded,
        Some(false),
        "and it says so"
    );
    assert_eq!(info(&rt, "g-count").unwrap().label.as_deref(), Some("5"));
    assert_eq!(chevron_turn(false), 0.0, "open: the chevron points down");
    assert_eq!(
        chevron_turn(true),
        -90.0,
        "folded: it turns a quarter, never text"
    );
}

#[derive(Default)]
struct D;

fn drags(_: &D, _: &mut Cx<D>) -> El {
    let host = |id: &'static str| el().key(id).w(400.0).h(32.0);
    col()
        .gap(sp(4.0))
        .padding(sp(4.0))
        .child(host("r-top").child(insertion_line("line-top", InsertionEdge::Top, 0.0)))
        .child(host("r-bottom").child(insertion_line("line-bottom", InsertionEdge::Bottom, 0.0)))
        .child(host("r-indent").child(insertion_line("line-indent", InsertionEdge::Top, 24.0)))
        .child(col().key("nest-box").w(400.0).child(nest_preview(
            "nest",
            24.0,
            "Draft the brief",
            None,
        )))
        .child(
            col()
                .w(300.0)
                .child(drag_overlay_surface("ov-one", 1, text("One task"))),
        )
        .child(
            col()
                .w(300.0)
                .child(drag_overlay_surface("ov-three", 3, text("Three tasks"))),
        )
        .child(host("r-sorted").child(sorted_note(
            "sorted",
            InsertionEdge::Top,
            "Sorted by due date",
        )))
}

#[test]
fn renders_every_variant() {
    let rt = mount(drags);
    let (top, line) = (rect(&rt, "r-top"), rect(&rt, "line-top"));
    assert!(
        (line[1] + line[3] / 2.0 - top[1]).abs() <= 1.5,
        "a top line sits on the row's top edge"
    );
    let (bottom, line) = (rect(&rt, "r-bottom"), rect(&rt, "line-bottom"));
    assert!(
        (line[1] + line[3] / 2.0 - (bottom[1] + bottom[3])).abs() <= 1.5,
        "a bottom line sits on its bottom edge"
    );
    let (indent, line) = (rect(&rt, "r-indent"), rect(&rt, "line-indent"));
    assert!(
        line[0] - indent[0] >= 23.0,
        "an indented line starts at the drop depth"
    );
    assert_eq!(
        rect(&rt, "nest")[0] - rect(&rt, "nest-box")[0],
        24.0,
        "the nest preview is indented a level"
    );
    assert!(
        info(&rt, "ov-three-count").is_some(),
        "several items carry a count badge"
    );
    assert!(info(&rt, "ov-one-count").is_none(), "one item does not");
    let (note, host) = (rect(&rt, "sorted"), rect(&rt, "r-sorted"));
    assert!(
        note[1] < host[1] && note[1] + note[3] > host[1],
        "the sorted note straddles the edge"
    );
}
