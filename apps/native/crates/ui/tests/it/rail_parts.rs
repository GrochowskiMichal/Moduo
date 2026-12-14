//! The rail's other parts and the item card: a section header folds and opens its menu, the
//! footer's current item is neutral and every item is named, the breadcrumb's crumbs press and
//! its separators are keyed, a card presses and reports its box.

use moduo_ui::primitives::{
    card_meta, root, AvatarHue, Breadcrumb, Crumb, ItemCard, MenuItem, MenuModel, MenuState,
    NavSectionHeader, Overlays, SidebarFooter, SidebarFooterItem,
};
use moduo_ui::rune::{col, Cx, El, Env, Runtime};
use moduo_ui::{theme, IconName, Token};

#[derive(Default)]
struct S {
    collapsed: bool,
    added: usize,
    more: MenuState,
    ctx: MenuState,
    went: Vec<&'static str>,
    card: Option<[f32; 4]>,
}

fn view(s: &S, cx: &mut Cx<S>) -> El {
    let mut overlays = Overlays::new(cx);
    let body = col()
        .w(300.0)
        .child(
            NavSectionHeader::new("projects", "Projects")
                .count(4)
                .collapsed(s.collapsed)
                .on_toggle(|s: &mut S| s.collapsed = !s.collapsed)
                .on_add("New project", |s: &mut S| s.added += 1)
                .menu(
                    MenuModel::new(vec![MenuItem::action("projects-m-sort", "Sort")]),
                    (&s.more, |s: &mut S| &mut s.more),
                    (&s.ctx, |s: &mut S| &mut s.ctx),
                )
                .build(&mut overlays),
        )
        .child(
            SidebarFooter::new(vec![
                SidebarFooterItem::new("archived", IconName::Archive, "Archived")
                    .active(true)
                    .on_select(|s: &mut S| s.went.push("archived")),
                SidebarFooterItem::new("deleted", IconName::Trash2, "Recently deleted")
                    .on_select(|s: &mut S| s.went.push("deleted")),
            ])
            .words(true)
            .build(),
        )
        .child(
            Breadcrumb::new("bc")
                .crumb(
                    Crumb::new("bc-project", "Marketing launch")
                        .dot(AvatarHue::SPREAD[0])
                        .on_press(|s: &mut S| s.went.push("project")),
                )
                .crumb(
                    Crumb::new("bc-section", "Week one")
                        .on_press(|s: &mut S| s.went.push("section")),
                )
                .crumb(Crumb::<S>::new("bc-here", "Draft").icon(IconName::Lock))
                .build(),
        )
        .child(
            ItemCard::new("card", "Write the brief")
                .meta(card_meta("Oct 12"))
                .on_press(|s: &mut S| s.went.push("card"))
                .on_bounds(|s: &mut S, r| s.card = Some(r))
                .build(),
        );
    root(body, overlays)
}

fn mount() -> Runtime<S> {
    let mut rt = Runtime::new(S::default(), view, (800.0, 600.0), Env::new(true, 2.0));
    settle(&mut rt);
    rt
}

fn settle(rt: &mut Runtime<S>) {
    for _ in 0..20 {
        rt.frame(1.0 / 60.0);
    }
    rt.settle_all();
    rt.frame(1.0 / 60.0);
}

fn info(rt: &Runtime<S>, key: &str) -> Option<moduo_ui::rune::runtime::ElementInfo> {
    rt.elements()
        .into_iter()
        .find(|e| !e.exiting && e.key.as_deref() == Some(key))
}

#[test]
fn a_section_header_folds_adds_and_opens_its_menu() {
    let mut rt = mount();
    assert_eq!(info(&rt, "projects").unwrap().expanded, Some(true));
    rt.click("projects");
    settle(&mut rt);
    assert!(rt.state.collapsed, "a press folds the section");
    assert_eq!(info(&rt, "projects").unwrap().expanded, Some(false));
    assert_eq!(
        info(&rt, "projects-add").unwrap().label.as_deref(),
        Some("New project")
    );
    rt.click("projects-add");
    settle(&mut rt);
    assert_eq!(rt.state.added, 1);
    rt.click("projects-more");
    settle(&mut rt);
    assert!(
        info(&rt, "projects-more-menu").is_some(),
        "⋯ opens the menu"
    );
    assert!(
        info(&rt, "projects-count").is_some(),
        "the count shares the slot"
    );
}

#[test]
fn the_footer_names_every_item_and_its_current_one_is_neutral() {
    let mut rt = mount();
    let archived = info(&rt, "archived").unwrap();
    assert_eq!(archived.label.as_deref(), Some("Archived"));
    assert_eq!(
        archived.help.as_deref(),
        Some("Archived"),
        "always with its tooltip"
    );
    assert_eq!(
        archived.fill,
        theme::c(Token::StateActive),
        "the current item is state-active"
    );
    assert_eq!(
        info(&rt, "deleted").unwrap().label.as_deref(),
        Some("Recently deleted")
    );
    rt.click("deleted");
    settle(&mut rt);
    assert_eq!(rt.state.went, ["deleted"]);
}

#[test]
fn the_breadcrumb_presses_and_keys_its_separators() {
    let mut rt = mount();
    assert_eq!(info(&rt, "bc").unwrap().label.as_deref(), Some("Location"));
    assert!(info(&rt, "bc-separator").is_some());
    assert!(info(&rt, "bc-separator-2").is_some());
    assert_eq!(
        info(&rt, "bc-section").unwrap().help.as_deref(),
        Some("Week one")
    );
    rt.click("bc-project");
    rt.click("bc-here");
    settle(&mut rt);
    assert_eq!(rt.state.went, ["project"], "the last crumb is not a button");
    assert!(!info(&rt, "bc-here").unwrap().focusable);
}

#[test]
fn a_card_presses_and_reports_its_box() {
    let mut rt = mount();
    let r = info(&rt, "card").unwrap().rect;
    assert_eq!(rt.state.card, Some(r), "the card's box, as laid out");
    rt.click("card");
    settle(&mut rt);
    assert_eq!(rt.state.went, ["card"]);
}
