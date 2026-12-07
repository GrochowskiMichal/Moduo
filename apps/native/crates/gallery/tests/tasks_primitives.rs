//! NV-5 (specs/native-visual-parity.md): the primitives React Tasks draws, measured on the
//! gallery's "Tasks glyphs" section at the three densities against the sizes React gives them.
//! The keys are the data-slots of `tasks-primitives.stories.tsx`, so the parity measures
//! (`tests/parity.rs`) line up one for one. Widths of boxes that hold text are left to those.

mod support;

use std::collections::BTreeMap;

use moduo_tokens::{Appearance, Token, Tokens};
use support::*;

fn boxes(density: &str) -> BTreeMap<String, (f32, f32)> {
    let rt = mount_sized(
        |g| {
            g.show("tasks");
            g.appearance = g.appearance.clone().with("density", density);
        },
        (1280.0, 2000.0),
    );
    let mut out = BTreeMap::new();
    for e in rt.elements() {
        if let (Some(k), false) = (e.key, e.exiting) {
            out.entry(k).or_insert((e.rect[3], e.rect[2]));
        }
    }
    out
}

/// (key, height, width): `None` where React's box depends on the text in it.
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
        ("tag-list-more", 16., None),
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

#[test]
fn the_tasks_primitives_match_react_at_three_densities() {
    let mut wrong = Vec::new();
    for density in ["comfortable", "compact", "dense"] {
        let got = boxes(density);
        for (key, h, w) in expected(density) {
            match got.get(key) {
                None => wrong.push(format!("{density}: no {key}")),
                Some(&(gh, gw)) => {
                    if (gh - h).abs() > 0.01 {
                        wrong.push(format!("{density}: {key} is {gh} high, React {h}"));
                    }
                    if let Some(w) = w {
                        if (gw - w).abs() > 0.01 {
                            wrong.push(format!("{density}: {key} is {gw} wide, React {w}"));
                        }
                    }
                }
            }
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}
