//! NV-19 (AC15, its native part): a look from `e2e/parity/scenes.json` reaches the native
//! appearance whole. `bun run parity --sweep` sets `MODUO_LOOK`; the native player turns that
//! look into the same appearance the web player stores, shade and accent included.
//!
//! The trap: a look that only carried theme, density and radius would capture every shade and
//! accent pass on black and mono, and the sweep would pass without testing anything.

use moduo_app::parity::Look;

fn look(json: serde_json::Value) -> Look {
    serde_json::from_value(json).expect("a look parses")
}

#[test]
fn a_look_carries_its_shade_and_accent() {
    let prefs = look(serde_json::json!({
        "theme": "dark",
        "density": "compact",
        "radius": "round",
        "shade": "plum",
        "accent": "teal",
    }))
    .prefs();
    assert_eq!(prefs.theme, "dark");
    assert_eq!(prefs.density, "compact");
    assert_eq!(prefs.radius, "round");
    assert_eq!(prefs.shade, "plum");
    assert_eq!(prefs.accent, "teal");
}

#[test]
fn a_look_without_shade_or_accent_is_black_and_mono() {
    let prefs = look(serde_json::json!({
        "theme": "dark",
        "density": "dense",
        "radius": "sharp",
    }))
    .prefs();
    assert_eq!(prefs.shade, "black");
    assert_eq!(prefs.accent, "mono");
    assert_eq!(prefs.density, "dense");
    assert_eq!(prefs.radius, "sharp");
}

#[test]
fn the_default_radius_is_soft() {
    let prefs = look(serde_json::json!({
        "theme": "dark",
        "density": "comfortable",
        "radius": "default",
    }))
    .prefs();
    assert_eq!(prefs.radius, "soft");
}

#[test]
fn every_look_in_the_scene_list_reaches_the_appearance() {
    let path =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../../e2e/parity/scenes.json");
    let file: moduo_app::parity::ScenesFile =
        serde_json::from_str(&std::fs::read_to_string(&path).expect("scenes.json")).unwrap();
    assert!(
        file.looks.len() > 1,
        "the sweep has more than the default look"
    );
    for (name, look) in &file.looks {
        let prefs = look.prefs();
        if let Some(shade) = &look.shade {
            assert_eq!(&prefs.shade, shade, "look {name}: shade");
        }
        if let Some(accent) = &look.accent {
            assert_eq!(&prefs.accent, accent, "look {name}: accent");
        }
        assert_eq!(prefs.density, look.density, "look {name}: density");
    }
}
