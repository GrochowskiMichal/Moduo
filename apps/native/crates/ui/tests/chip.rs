//! NF-18 chips: sizes and shapes on the control rungs, a 24 px remove target, picker pills, tag
//! chips.

use moduo_tokens::Token;
use moduo_ui::primitives::{
    root, AvatarHue, Chip, ChipShape, ChipSize, MenuItem, MenuModel, MenuState, Overlays,
    PickerPill, TagAddButton, TagChip, TagChipList, TagChipSize, TagFace,
};
use moduo_ui::rune::{self, Cx, El, Env, Key, KeyEvent, Mods, Runtime};
use moduo_ui::theme;

#[derive(Default)]
struct State {
    removed: bool,
    tag_removed: bool,
    filtered: Option<String>,
    menu: MenuState,
    who_open: bool,
}

fn view(s: &State, cx: &mut Cx<State>) -> El {
    let mut overlays = Overlays::new(cx);
    let tags = ["a", "b", "c", "d", "e"]
        .iter()
        .map(|id| TagFace {
            id: id.to_string(),
            name: format!("Tag {id}"),
            hue: AvatarHue::Blue,
        })
        .collect();
    let body = rune::col()
        .items_start()
        .gap(16.0) // design-literal: test layout
        .child(Chip::new("sm-md", "Design").build())
        .child(
            Chip::new("sm-full", "Design")
                .shape(ChipShape::Full)
                .build(),
        )
        .child(Chip::new("xs-md", "Design").size(ChipSize::Xs).build())
        .child(
            Chip::new("xs-full", "Design")
                .size(ChipSize::Xs)
                .shape(ChipShape::Full)
                .active(true)
                .build(),
        )
        .child(
            Chip::new("tag", "Launch")
                .on_remove(|s: &mut State| s.removed = true)
                .build(),
        )
        .child(PickerPill::new("due", "Due", None).menu(
            MenuModel::new(vec![MenuItem::action("today", "Today")]),
            &s.menu,
            |s: &mut State| &mut s.menu,
            &mut overlays,
        ))
        .child(
            PickerPill::new("who", "Assignee", Some("Anna".into())).popover(
                s.who_open,
                rune::text("People"),
                |s: &mut State, open| s.who_open = open,
                &mut overlays,
            ),
        )
        .child(
            TagChip::new("t-md", "Launch", AvatarHue::Green)
                .size(TagChipSize::Md)
                .on_remove(|s: &mut State| s.tag_removed = true)
                .build(),
        )
        .child(TagChip::new("t-sm", "Launch", AvatarHue::Green).build())
        .child(TagAddButton::new("t-add").build())
        .child(
            TagChipList::new("list", tags)
                .on_tag(|s: &mut State, id| s.filtered = Some(id.to_string()))
                .build(),
        );
    root(body, overlays)
}

fn mount() -> Runtime<State> {
    let mut rt = Runtime::new(State::default(), view, (600.0, 800.0), Env::new(true, 2.0));
    rt.frame(0.0);
    rt
}

fn find(rt: &Runtime<State>, key: &str) -> Option<rune::runtime::ElementInfo> {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key) && !e.exiting)
}

fn size(rt: &Runtime<State>, key: &str) -> (f32, f32) {
    let e = find(rt, key).unwrap_or_else(|| panic!("no {key}"));
    (e.rect[2], e.rect[3])
}

fn settle(rt: &mut Runtime<State>) {
    for _ in 0..30 {
        rt.frame(1.0 / 60.0);
    }
}

#[test]
fn renders_every_size_and_shape() {
    let rt = mount();
    let (sm, xs) = (theme::px(Token::CtrlHSm), theme::px(Token::CtrlHXs));
    for id in ["sm-md", "sm-full"] {
        assert_eq!(size(&rt, id).1, sm, "{id} sits on the small control rung");
    }
    for id in ["xs-md", "xs-full"] {
        assert_eq!(size(&rt, id).1, xs, "{id} sits on the inline rung");
    }
}

#[test]
fn the_remove_button_has_a_24_px_hit_area() {
    let mut rt = mount();
    let min = theme::px(Token::HitMin);
    let (w, h) = size(&rt, "tag-remove");
    assert!(w >= min && h >= min, "{w}x{h} is under the hit minimum");
    assert_eq!(
        size(&rt, "tag").1,
        size(&rt, "sm-md").1,
        "and the chip does not grow"
    );
    rt.click("tag-remove");
    rt.frame(0.0);
    assert!(rt.state.removed);
}

#[test]
fn a_picker_pill_opens_a_menu_or_a_popover() {
    let mut rt = mount();
    let label = |rt: &Runtime<State>, k: &str| find(rt, k).and_then(|e| e.label);
    assert_eq!(
        label(&rt, "due").as_deref(),
        Some("Due"),
        "unset: the field's name"
    );
    assert_eq!(
        label(&rt, "who").as_deref(),
        Some("Assignee: Anna"),
        "set: the name carries both"
    );
    rt.click("due");
    settle(&mut rt);
    assert!(
        find(&rt, "due-menu").is_some(),
        "a menu pill opens its menu"
    );
    rt.key(KeyEvent {
        key: Key::Escape,
        mods: Mods::default(),
    });
    settle(&mut rt);
    assert!(!rt.state.menu.is_open());
    rt.click("who");
    settle(&mut rt);
    assert!(
        find(&rt, "who-popover-surface").is_some(),
        "a popover pill opens its popover"
    );
}

#[test]
fn tag_chips_draw_their_sizes_and_remove() {
    let mut rt = mount();
    assert_eq!(size(&rt, "t-sm").1, TagChipSize::Sm.height());
    assert_eq!(size(&rt, "t-md").1, TagChipSize::Md.height());
    assert_eq!(size(&rt, "t-add"), (22.0, 22.0), "the + is round, md");
    let min = theme::px(Token::HitMin);
    let (w, h) = size(&rt, "t-md-remove");
    assert!(w >= min && h >= min, "{w}x{h} is under the hit minimum");
    assert_eq!(
        find(&rt, "t-md-remove").and_then(|e| e.label).as_deref(),
        Some("Remove tag Launch")
    );
    rt.click("t-md-remove");
    rt.frame(0.0);
    assert!(rt.state.tag_removed);
}

#[test]
fn a_tag_list_caps_and_folds_the_rest() {
    let mut rt = mount();
    assert!(find(&rt, "list-c").is_some());
    assert!(find(&rt, "list-d").is_none(), "only the first three");
    assert_eq!(
        find(&rt, "list-more").and_then(|e| e.label).as_deref(),
        Some("2 more tags: Tag d, Tag e")
    );
    assert!(size(&rt, "list-a").0 <= 96.0, "max-w-24");
    rt.click("list-b-label");
    rt.frame(0.0);
    assert_eq!(rt.state.filtered.as_deref(), Some("b"));
}
