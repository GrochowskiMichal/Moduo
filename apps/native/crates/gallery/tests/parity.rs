//! NF-32: measures every gallery section at the three densities, for comparison with Storybook
//! (e2e/tests/visual/native-parity.spec.ts). Manual, never CI:
//!   PARITY_OUT=/tmp/native.json cargo test -p moduo-gallery --test parity -- --ignored

mod support;

use std::collections::BTreeMap;

use moduo_gallery::PAGES;
use support::*;

/// Section → density → element key → (height, width).
type Boxes = BTreeMap<String, BTreeMap<String, BTreeMap<String, (f32, f32)>>>;

#[test]
#[ignore]
fn measure_every_section() {
    let mut out: Boxes = BTreeMap::new();
    for (i, page) in PAGES.iter().enumerate() {
        for density in ["comfortable", "compact", "dense"] {
            let rt = mount_sized(
                |g| {
                    g.select(i);
                    g.appearance = g.appearance.clone().with("density", density);
                },
                (1280.0, 4000.0),
            );
            let entry = out
                .entry(page.name.to_string())
                .or_default()
                .entry(density.into())
                .or_default();
            for e in rt.elements() {
                if let (Some(k), false) = (e.key, e.exiting) {
                    entry.entry(k).or_insert((e.rect[3], e.rect[2]));
                }
            }
        }
    }
    let path = std::env::var("PARITY_OUT").unwrap_or_else(|_| "native-parity.json".into());
    std::fs::write(path, serde_json::to_string_pretty(&out).unwrap()).unwrap();
}
