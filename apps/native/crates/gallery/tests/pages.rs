//! Every section draws, every scene opens what it names, the strip switches the appearance, and
//! the demos keep their state in the window's.

mod support;

use moduo_gallery::{Gallery, PAGES};
use moduo_ui::theme;
use support::*;

#[test]
fn every_section_renders() {
    assert!(PAGES.iter().any(|p| p.id == "tokens"));
    for (i, page) in PAGES.iter().enumerate() {
        let rt = mount(|g| g.select(i));
        let drawn = live(&rt, &format!("gallery-page/{}", page.id))
            .unwrap_or_else(|| panic!("{} drew nothing", page.name));
        assert!(
            drawn.rect[3] > 0.0,
            "{} is empty: {:?}",
            page.name,
            drawn.rect
        );
        assert!(
            live(&rt, &format!("gallery-nav/{}", page.id)).is_some(),
            "the sidebar has no row for {}",
            page.name
        );
    }
}

#[test]
fn every_scene_opens_a_section() {
    let spec = moduo_gallery::spec();
    for page in PAGES {
        assert!(
            spec.scenes.iter().any(|(name, _)| *name == page.id),
            "no scene for {}",
            page.id
        );
    }
    for (name, scene) in spec.scenes {
        let mut g = Gallery::default();
        scene(&mut g);
        let id = PAGES[g.page].id;
        assert!(
            name.starts_with(id),
            "scene {name} opens {id}, not a section of its name"
        );
    }
}

#[test]
fn open_scenes_mount_their_surfaces() {
    for (scene, key) in [
        ("menus-open", "g-rename"),
        ("modals-dialog", "g-dlg"),
        ("modals-alert", "g-destroy"),
        ("command-dialog", "g-palette"),
        ("toasts-shown", moduo_ui::primitives::TOAST_HOST),
    ] {
        let spec = moduo_gallery::spec();
        let (_, f) = spec
            .scenes
            .iter()
            .find(|(n, _)| *n == scene)
            .expect("the scene exists");
        let rt = mount(f);
        assert!(live(&rt, key).is_some(), "{scene} shows no {key}");
    }
}

#[test]
fn a_sidebar_press_shows_that_section() {
    let mut rt = mount(|_| {});
    click(&mut rt, "gallery-nav/menus");
    assert!(live(&rt, "gallery-page/menus").is_some());
    assert!(live(&rt, "gallery-page/tokens").is_none());
}

#[test]
fn the_strip_switches_every_axis_live() {
    let mut rt = mount(|_| {});
    assert_eq!(
        theme::appearance().attr("theme"),
        Some("dark"),
        "system dark"
    );
    click(&mut rt, "axis-density");
    assert_eq!(theme::appearance().attr("density"), Some("compact"));
    click(&mut rt, "axis-theme"); // system → dark
    click(&mut rt, "axis-theme"); // dark → light
    assert!(!theme::is_dark());
    assert_eq!(
        read(&mut rt, |g| g.appearance.attr("theme").map(str::to_owned)),
        Some("light".into())
    );
    for axis in ["shade", "accent", "radius", "font", "motion"] {
        let before = theme::appearance().attr(axis).map(str::to_owned);
        click(&mut rt, &format!("axis-{axis}"));
        assert_ne!(
            theme::appearance().attr(axis).map(str::to_owned),
            before,
            "{axis} did not move"
        );
    }
}

#[test]
fn demos_keep_their_state_in_the_window() {
    let mut rt = mount(|g| g.show("controls"));
    click(&mut rt, "cb");
    assert!(read(&mut rt, |g| g.controls.checked));
    click(&mut rt, "sw");
    assert!(read(&mut rt, |g| g.controls.on));

    let mut rt = mount(|g| g.show("menus"));
    click(&mut rt, "g-menu-btn");
    assert!(live(&rt, "g-rename").is_some(), "the menu opens");
    click(&mut rt, "g-dup");
    assert_eq!(
        read(&mut rt, |g| g.menus.last.clone()),
        Some("Duplicate".into())
    );

    let mut rt = mount(|g| g.show("modals"));
    click(&mut rt, "g-open-dlg");
    assert!(live(&rt, "g-dlg").is_some(), "the dialog opens");
    click(&mut rt, "g-dlg-save");
    assert!(live(&rt, "g-dlg").is_none(), "Save closes it");

    let mut rt = mount(|g| g.show("toasts"));
    click(&mut rt, "g-t-success");
    assert!(live(&rt, moduo_ui::primitives::TOAST_HOST).is_some());
}
