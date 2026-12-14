//! NV-5 (specs/native-visual-parity.md): the primitives React Tasks draws that `moduo-ui` lacked,
//! measured on the gallery's "Tasks glyphs" page at the three densities against the sizes React
//! gives them. The same ids are the data-slots of `tasks-primitives.stories.tsx`, so the NF-32
//! measures (`tests/parity.rs`, `e2e/tests/visual/native-parity.spec.ts`) line up one for one.
//! Widths of boxes that hold text are left to those measures: the test text system has no fonts.

use std::collections::BTreeMap;

use moduo_tokens::{Appearance, Token, Tokens};
use moduo_ui::gpui::{self, div, prelude::*, px, size, Context, TestAppContext, Window};

struct Host(usize);

impl Render for Host {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let pages = moduo_gallery::pages();
        div().size_full().child(pages[self.0].render(window, cx))
    }
}

fn boxes(cx: &mut TestAppContext, density: &str) -> BTreeMap<String, (f32, f32)> {
    let page = moduo_gallery::pages()
        .iter()
        .position(|p| p.name() == "Tasks glyphs")
        .expect("the gallery has a Tasks glyphs page");
    cx.update(|cx| {
        moduo_ui::theme::set_appearance(cx, Appearance::default().with("density", density))
    });
    let (_, vcx) = cx.add_window_view(move |_, _| Host(page));
    vcx.simulate_resize(size(px(1280.), px(2000.)));
    vcx.run_until_parked();
    let mut out = BTreeMap::new();
    for (id, h, w) in vcx.update(|window, _| moduo_ui::element_boxes(window)) {
        out.entry(id).or_insert((h, w));
    }
    out
}

/// (id, height, width): `None` where React's box depends on the text in it.
fn expected(density: &str) -> Vec<(&'static str, f32, Option<f32>)> {
    let t = Tokens::load().resolve(&Appearance::default().with("density", density));
    let tok = |k: Token| t.px(k).expect("a px token");
    let (icon_xs, icon_sm, icon, ctrl_sm) = (
        tok(Token::IconXs),
        tok(Token::IconSm),
        tok(Token::Icon),
        tok(Token::CtrlHSm),
    );
    vec![
        // tag-chip.tsx: drawn sizes, not density-scaled. sm h-4.5, md h-5.5, a size-1.5 dot.
        ("tag-chip", 18., None),
        ("tag-chip-md", 22., None),
        ("tag-chip-active", 18., None),
        ("tag-dot", 6., Some(6.)),
        // TagAddButton: round, at the chips' height (size-4.5 / size-5.5).
        ("tag-add", 18., Some(18.)),
        ("tag-add-md", 22., Some(22.)),
        // TagChipList's quiet "+n": text-xs on its own line height (16 px).
        ("tag-chip-more", 16., None),
        // task-detail-header.tsx: a crumb is min-h ctrl-h-sm; ChevronRight size-icon-xs between.
        ("breadcrumb-crumb", ctrl_sm, None),
        ("breadcrumb-separator", icon_xs, Some(icon_xs)),
        // status-icon.tsx and level-icons.tsx: size-icon-sm.
        ("status-icon", icon_sm, Some(icon_sm)),
        ("priority-icon", icon_sm, Some(icon_sm)),
        ("energy-icon", icon_sm, Some(icon_sm)),
        // assignee-avatar.tsx: PersonAvatar on the icon rung (size-icon) and sm (size-6).
        ("assignee-avatar", icon, Some(icon)),
        ("assignee-avatar-sm", 24., Some(24.)),
        // plan-view-header.tsx ToolbarSeparator: a vertical Separator, h-4, 1 px.
        ("toolbar-separator", 16., Some(1.)),
    ]
}

#[gpui::test]
fn the_tasks_primitives_match_react_at_three_densities(cx: &mut TestAppContext) {
    cx.update(moduo_ui::init);
    let mut wrong = Vec::new();
    for density in ["comfortable", "compact", "dense"] {
        let got = boxes(cx, density);
        for (id, h, w) in expected(density) {
            match got.get(id) {
                None => wrong.push(format!("{density}: no {id}")),
                Some(&(gh, gw)) => {
                    if (gh - h).abs() > 0.01 {
                        wrong.push(format!("{density}: {id} is {gh} high, React {h}"));
                    }
                    if let Some(w) = w {
                        if (gw - w).abs() > 0.01 {
                            wrong.push(format!("{density}: {id} is {gw} wide, React {w}"));
                        }
                    }
                }
            }
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}
