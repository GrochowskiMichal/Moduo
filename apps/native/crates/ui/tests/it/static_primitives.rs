//! The static primitives draw in every variant at every density, a collection header is one small
//! control tall, a zero count draws nothing, a label press focuses its control, the skeleton stops
//! under reduced motion, progress clamps.

use moduo_tokens::{Appearance, Token};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{
    Badge, BadgeVariant, CollectionHeader, DetailTitle, DetailTitleSize, EmptySize, EmptyState,
    Eyebrow, EyebrowTone, Kbd, Label, MetaCount, Progress, ProgressSize, Separator, Skeleton,
};
use moduo_ui::rune::{self, Cx, El, Env, Runtime};
use moduo_ui::text::TextRole;
use moduo_ui::{sp, theme};

/// Every variant and size, each in a box the test can find.
fn item(name: &str, element: El) -> El {
    rune::row().key(name.to_string()).w_full().child(element)
}

fn all(_: &(), _: &mut Cx<()>) -> El {
    let mut items = vec![
        item("kbd", Kbd::new("⌘K").build()),
        item("separator-h", Separator::horizontal().build()),
        item(
            "separator-v",
            rune::row().h(sp(8.)).child(Separator::vertical().build()),
        ),
        item("label", Label::new("Name").build()),
        item(
            "detail-rail",
            DetailTitle::new("Rail title")
                .size(DetailTitleSize::Rail)
                .build(),
        ),
        item(
            "detail-lead",
            DetailTitle::new("Lead title")
                .size(DetailTitleSize::Lead)
                .build(),
        ),
        item(
            "detail-page",
            DetailTitle::new("Page title")
                .size(DetailTitleSize::Page)
                .build(),
        ),
        item(
            "empty-page",
            rune::col().h(sp(60.)).w_full().child(
                EmptyState::new("Nothing here")
                    .icon(IconName::Inbox)
                    .description("Add a task")
                    .hint("Press C")
                    .size(EmptySize::Page)
                    .build(),
            ),
        ),
        item(
            "empty-inline",
            EmptyState::new("Nothing here")
                .size(EmptySize::Inline)
                .build(),
        ),
        item(
            "collection",
            CollectionHeader::new("Subtasks").count("1/3").build(),
        ),
        item(
            "meta",
            MetaCount::new(IconName::MessageSquare, 3, "comments").build(),
        ),
        item(
            "progress-sm",
            Progress::new(1.0, 3.0, "Done")
                .size(ProgressSize::Sm)
                .build(),
        ),
        item(
            "progress-md",
            Progress::new(2.0, 3.0, "Done md")
                .size(ProgressSize::Md)
                .build(),
        ),
        item("skeleton", Skeleton::new().build()),
    ];
    for (i, variant) in BadgeVariant::ALL.iter().enumerate() {
        items.push(item(
            &format!("badge-{i}"),
            Badge::new("Badge").variant(*variant).build(),
        ));
    }
    for (i, tone) in EyebrowTone::ALL.iter().enumerate() {
        items.push(item(
            &format!("eyebrow-{i}"),
            Eyebrow::new("Section").tone(*tone).build(),
        ));
    }
    rune::col().w_full().children(items)
}

#[test]
fn renders_every_variant_and_size() {
    for density in ["comfortable", "compact", "dense"] {
        theme::set_appearance(Appearance::default().with("density", density));
        let mut rt = Runtime::new((), all, (600.0, 1400.0), Env::new(true, 2.0));
        rt.frame(0.0);
        let mut names: Vec<String> = [
            "kbd",
            "separator-h",
            "separator-v",
            "label",
            "detail-rail",
            "detail-lead",
            "detail-page",
            "empty-page",
            "empty-inline",
            "collection",
            "meta",
            "progress-sm",
            "progress-md",
            "skeleton",
        ]
        .map(String::from)
        .to_vec();
        names.extend((0..7).map(|i| format!("badge-{i}")));
        names.extend((0..5).map(|i| format!("eyebrow-{i}")));
        for name in &names {
            let r = rt
                .presented(name)
                .unwrap_or_else(|| panic!("{name} drew nothing at {density}"))
                .0;
            assert!(r[3] > 0.0, "{name} has no height at {density}");
        }
        // A collection header is one small control tall (h-(--ctrl-h-sm)).
        assert_eq!(
            rt.presented("collection").unwrap().0[3],
            theme::px(Token::CtrlHSm)
        );
        // The progress bars are h-0.5 and h-1.5, named for a screen reader.
        assert_eq!(rt.presented("progress-Done").unwrap().0[3], sp(0.5));
        assert_eq!(rt.presented("progress-Done md").unwrap().0[3], sp(1.5));
        let els = rt.elements();
        let bar = els
            .iter()
            .find(|e| e.key.as_deref() == Some("progress-Done"))
            .unwrap();
        assert_eq!(
            (bar.role, bar.label.as_deref()),
            ("progressbar", Some("Done"))
        );
        let meta = els
            .iter()
            .find(|e| e.key.as_deref() == Some("meta-message-square-comments"))
            .unwrap();
        assert_eq!(meta.label.as_deref(), Some("3 comments"));
        // A vertical separator is as tall as its row.
        assert_eq!(rt.presented("separator-v").unwrap().0[3], sp(8.));
    }
}

#[test]
fn a_meta_count_of_zero_draws_nothing() {
    fn view(_: &(), _: &mut Cx<()>) -> El {
        rune::row().child(
            rune::row()
                .key("zero")
                .child(MetaCount::new(IconName::Paperclip, 0, "files").build()),
        )
    }
    let mut rt = Runtime::new((), view, (200.0, 100.0), Env::new(true, 2.0));
    rt.frame(0.0);
    assert_eq!(rt.presented("zero").unwrap().0[2], 0.0);
}

#[test]
fn eyebrows_are_uppercase_in_the_eyebrow_role() {
    fn view(_: &(), _: &mut Cx<()>) -> El {
        rune::col().child(Eyebrow::new("Section").key("eb").build())
    }
    let mut rt = Runtime::new((), view, (200.0, 100.0), Env::new(true, 2.0));
    rt.frame(0.0);
    let els = rt.elements();
    let eb = els.iter().find(|e| e.key.as_deref() == Some("eb")).unwrap();
    assert_eq!(eb.text.as_deref(), Some("SECTION"));
    // Chrome and eyebrows take the body leading (text_roles.rs).
    let r = theme::tokens();
    let style = TextRole::Eyebrow.style_in(&r);
    assert_eq!(style.line_height, style.size * 1.5);
    assert_eq!(eb.text_color, Some(theme::c(Token::MutedForeground)));
}

#[derive(Default)]
struct Field {
    focused: bool,
}

fn labelled(_: &Field, _: &mut Cx<Field>) -> El {
    rune::col()
        .child(
            Label::new("Name")
                .for_control("control")
                .key("label")
                .build(),
        )
        .child(
            rune::el()
                .key("control")
                .focusable(true)
                .h(sp(8.))
                .w_full()
                .on_focus_change(|s: &mut Field, focused, _| s.focused = focused),
        )
}

#[test]
fn a_label_press_focuses_its_control() {
    let mut rt = Runtime::new(
        Field::default(),
        labelled,
        (300.0, 200.0),
        Env::new(true, 2.0),
    );
    rt.frame(0.0);
    rt.click("label");
    rt.frame(1.0 / 60.0);
    assert!(rt.state.focused, "the control took focus");
}

#[test]
fn the_skeleton_stops_pulsing_under_reduced_motion() {
    assert!(Skeleton::pulses());
    theme::set_appearance(Appearance::default().with("motion", "reduced"));
    assert!(!Skeleton::pulses());
    theme::set_appearance(Appearance::default().prefers_reduced_motion(true));
    assert!(!Skeleton::pulses());
    theme::set_appearance(Appearance::default());
}

#[test]
fn progress_clamps_its_value() {
    assert_eq!(Progress::fraction(5.0, 3.0), 1.0);
    assert_eq!(Progress::fraction(-1.0, 3.0), 0.0);
    assert_eq!(Progress::fraction(1.0, 0.0), 0.0);
    assert_eq!(Progress::fraction(1.0, 4.0), 0.25);
}
