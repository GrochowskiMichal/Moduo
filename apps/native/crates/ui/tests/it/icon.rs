//! The icon set: every name embedded, the ladder following density, the web app's names present,
//! the Moduo mark embedded.

use moduo_tokens::{Appearance, Tokens};
use moduo_ui::icon::{IconName, IconSize};
use moduo_ui::mark::MODUO_MARK;

#[test]
fn every_icon_name_has_an_embedded_svg() {
    assert!(IconName::ALL.len() > 100);
    for icon in IconName::ALL {
        let svg = icon.icon();
        assert!(
            svg.body.starts_with("<svg"),
            "{} is not an SVG",
            icon.path()
        );
        assert!(svg.view_box().is_some(), "{} has no viewBox", icon.path());
    }
    assert!(MODUO_MARK.body.starts_with("<svg"));
    assert!(MODUO_MARK.view_box().is_some());
}

#[test]
fn an_icon_inside_a_control_follows_the_density_ladder() {
    let tokens = Tokens::load();
    let comfortable = tokens.resolve(&Appearance::default());
    let dense = tokens.resolve(&Appearance::default().with("density", "dense"));
    assert_eq!(IconSize::Xs.px_in(&comfortable), 12.0);
    assert_eq!(IconSize::Sm.px_in(&comfortable), 14.0);
    assert_eq!(IconSize::Md.px_in(&comfortable), 16.0);
    assert_eq!(IconSize::Lg.px_in(&comfortable), 20.0);
    assert_eq!(IconSize::Sm.px_in(&dense), 12.5);
    assert_eq!(IconSize::Lg.px_in(&dense), 16.0);
}

#[test]
fn the_web_apps_named_icons_exist() {
    // components/ui/icon.tsx names these; the native names follow lucide's.
    for name in [
        "bell",
        "settings",
        "trash-2",
        "search",
        "ground-roots",
        "chevron-down",
        "x",
    ] {
        assert!(IconName::ALL.iter().any(|i| i.name() == name), "no {name}");
    }
}
