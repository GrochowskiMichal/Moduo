//! NF-32: measures every gallery page at the three densities, for comparison with Storybook
//! (e2e/tests/visual/native-parity.spec.ts). The "Tasks glyphs" page (NV-5) names its elements
//! with the data-slots of `tasks-primitives.stories.tsx`, so those two compare key for key; its
//! sizes are also held in CI by `tests/tasks_primitives.rs`. Manual, never CI:
//!   PARITY_OUT=/tmp/native.json cargo test -p moduo-gallery --test parity -- --ignored

use std::collections::BTreeMap;

use moduo_tokens::Appearance;
use moduo_ui::gpui::{self, div, prelude::*, px, size, Context, TestAppContext, Window};

/// Page → density → element id → (height, width).
type Boxes = BTreeMap<String, BTreeMap<String, BTreeMap<String, (f32, f32)>>>;

struct Host(usize);

impl Render for Host {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let pages = moduo_gallery::pages();
        div().size_full().child(pages[self.0].render(window, cx))
    }
}

#[gpui::test]
#[ignore]
fn measure_every_page(cx: &mut TestAppContext) {
    cx.update(moduo_ui::init);
    let mut out: Boxes = BTreeMap::new();
    let count = moduo_gallery::pages().len();
    for page in 0..count {
        let name = moduo_gallery::pages()[page].name().to_string();
        for density in ["comfortable", "compact", "dense"] {
            cx.update(|cx| {
                moduo_ui::theme::set_appearance(cx, Appearance::default().with("density", density))
            });
            let (_, vcx) = cx.add_window_view(move |_, _| Host(page));
            vcx.simulate_resize(size(px(1280.), px(4000.)));
            vcx.run_until_parked();
            let boxes = vcx.update(|window, _| moduo_ui::element_boxes(window));
            let entry = out
                .entry(name.clone())
                .or_default()
                .entry(density.into())
                .or_default();
            for (id, h, w) in boxes {
                entry.entry(id).or_insert((h, w));
            }
        }
    }
    let path = std::env::var("PARITY_OUT").unwrap_or_else(|_| "native-parity.json".into());
    std::fs::write(path, serde_json::to_string_pretty(&out).unwrap()).unwrap();
}
