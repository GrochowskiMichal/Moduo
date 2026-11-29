//! The three-panel shell every module renders in (`feature-panels-shell.tsx`, `panel-events.ts`):
//! the left rail, the centre and the right panel, resizable (left at least 240, right at least
//! 280), with a bottom bar holding both toggles. Each module keeps its own sizes and open state in
//! `panels.json`; the layouts live in an app-level entity, so they survive the shell remounting on
//! boot and on a workspace switch. Density never changes the frame.

use std::collections::HashMap;
use std::path::Path;

use moduo_ui::gpui::{
    div, prelude::*, px, AnyView, Context, Entity, FocusHandle, SharedString, Window,
};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{IconButton, Panel, PanelGroup};
use moduo_ui::space::sp;
use moduo_ui::theme;
use moduo_ui::tokens::Token;
use serde::{Deserialize, Serialize};

use crate::prefs::DeviceStore;

/// The left rail's floor.
pub const LEFT_MIN: f32 = 240.0; // design-literal: feature-panels-shell.tsx LEFT_MIN
/// The right panel's floor, so property values wrap instead of truncating.
pub const RIGHT_MIN: f32 = 280.0; // design-literal: feature-panels-shell.tsx RIGHT_MIN
/// 20% of the window the app opens at.
const LEFT_DEFAULT: f32 = 256.0; // design-literal: 20% of the 1280 px opening width

/// One module's panels.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct PanelLayout {
    pub left_open: bool,
    pub right_open: bool,
    pub left: f32,
    pub right: f32,
}

impl Default for PanelLayout {
    fn default() -> Self {
        Self {
            left_open: true,
            right_open: true,
            left: LEFT_DEFAULT,
            right: RIGHT_MIN,
        }
    }
}

/// Every module's layout on this device. Saved on each change (a drag end or a toggle).
pub struct Layouts {
    store: DeviceStore<HashMap<String, PanelLayout>>,
    all: HashMap<String, PanelLayout>,
}

impl Layouts {
    pub fn new(data_dir: &Path) -> Self {
        let store = DeviceStore::new(data_dir.join("panels.json"));
        let all = store.load();
        Self { store, all }
    }

    pub fn get(&self, module: &str) -> PanelLayout {
        let mut l = self.all.get(module).copied().unwrap_or_default();
        l.left = l.left.max(LEFT_MIN);
        l.right = l.right.max(RIGHT_MIN);
        l
    }

    fn change(&mut self, module: &str, f: impl FnOnce(&mut PanelLayout)) {
        let mut l = self.get(module);
        f(&mut l);
        self.all.insert(module.to_string(), l);
        if let Err(e) = self.store.save(&self.all) {
            tracing::warn!("panels.json not saved: {e}");
        }
    }

    /// New widths from a drag, held at the minimums.
    pub fn set_sizes(&mut self, module: &str, left: f32, right: f32) {
        self.change(module, |l| {
            l.left = left.max(LEFT_MIN);
            l.right = right.max(RIGHT_MIN);
        });
    }

    pub fn toggle_left(&mut self, module: &str) {
        self.change(module, |l| l.left_open = !l.left_open);
    }

    pub fn toggle_right(&mut self, module: &str) {
        self.change(module, |l| l.right_open = !l.right_open);
    }
}

/// The device's layouts, held by the app so they outlive any shell.
pub struct SharedLayouts(pub Entity<Layouts>);

impl moduo_ui::gpui::Global for SharedLayouts {}

/// Loads `panels.json` once, at start-up.
pub fn init(cx: &mut moduo_ui::gpui::App, data_dir: &Path) {
    let layouts = cx.new(|_| Layouts::new(data_dir));
    cx.set_global(SharedLayouts(layouts));
}

/// One module's shell. The panes' contents arrive with each module (spec 2).
pub struct PanelsShell {
    module: &'static str,
    layouts: Entity<Layouts>,
    center: FocusHandle,
    /// The module's left and centre panes (empty until a module brings them).
    panes: Option<(AnyView, AnyView)>,
    /// The module's right pane (Tasks: the task detail).
    right: Option<AnyView>,
}

impl PanelsShell {
    pub fn new(
        module: &'static str,
        layouts: Entity<Layouts>,
        _window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        cx.observe(&layouts, |_, _, cx| cx.notify()).detach();
        Self {
            module,
            layouts,
            center: cx.focus_handle(),
            panes: None,
            right: None,
        }
    }

    /// The module's rail and centre.
    pub fn with_panes(mut self, left: AnyView, center: AnyView) -> Self {
        self.panes = Some((left, center));
        self
    }

    /// The module's right pane.
    pub fn with_right(mut self, right: AnyView) -> Self {
        self.right = Some(right);
        self
    }

    fn toggle(&mut self, left: bool, window: &mut Window, cx: &mut Context<Self>) {
        let module = self.module;
        self.layouts.update(cx, |l, cx| {
            if left {
                l.toggle_left(module);
            } else {
                l.toggle_right(module);
            }
            cx.notify();
        });
        self.center.focus(window, cx);
    }
}

fn pane(
    id: &'static str,
    label: &'static str,
    cx: &mut Context<PanelsShell>,
) -> impl IntoElement + ParentElement {
    moduo_ui::findable(div().id(id).aria_label(label))
        .size_full()
        .min_h_0()
        .min_w_0()
        .flex()
        .flex_col()
        .overflow_hidden()
        .rounded(theme::px(cx, Token::RadiusXl))
        .border_1()
        .border_color(theme::color(cx, Token::Border))
        .bg(theme::color(cx, Token::Card))
        .p(theme::px(cx, Token::PanelPad))
}

impl Render for PanelsShell {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let layout = self.layouts.read(cx).get(self.module);
        let me = cx.entity();
        let resize_layouts = self.layouts.clone();
        let module = self.module;
        let (left_label, right_label): (SharedString, SharedString) = (
            if layout.left_open {
                "Collapse left panel"
            } else {
                "Expand left panel"
            }
            .into(),
            if layout.right_open {
                "Collapse right panel"
            } else {
                "Expand right panel"
            }
            .into(),
        );
        let (left_view, center_view) = self.panes.clone().unzip();
        let center = moduo_ui::findable(div().id("panel-center").aria_label("Centre"))
            .track_focus(&self.center)
            .size_full()
            .min_h_0()
            .min_w_0()
            .overflow_hidden()
            .rounded(theme::px(cx, Token::RadiusXl))
            .border_1()
            .border_color(theme::color(cx, Token::Border))
            .bg(theme::color(cx, Token::Card))
            .children(center_view);
        let group = PanelGroup::new(format!("{module}-panels"))
            .panel(
                Panel::new(format!("{module}-left"))
                    .size(px(layout.left))
                    .min(px(LEFT_MIN))
                    .visible(layout.left_open)
                    .child(pane("panel-left", "Left panel", cx).children(left_view)),
            )
            .panel(Panel::new(format!("{module}-center")).child(center))
            .panel(
                Panel::new(format!("{module}-right"))
                    .size(px(layout.right))
                    .min(px(RIGHT_MIN))
                    .visible(layout.right_open)
                    .child(pane("panel-right", "Right panel", cx).children(self.right.clone())),
            )
            .on_resize(move |widths, _, cx| {
                let (first, last) = (widths.first().copied(), widths.last().copied());
                resize_layouts.update(cx, |l, cx| {
                    let cur = l.get(module);
                    let left = if cur.left_open {
                        first.map_or(cur.left, f32::from)
                    } else {
                        cur.left
                    };
                    let right = if cur.right_open {
                        last.map_or(cur.right, f32::from)
                    } else {
                        cur.right
                    };
                    l.set_sizes(module, left, right);
                    cx.notify();
                });
            });
        let (m1, m2) = (me.clone(), me);
        div()
            .size_full()
            .flex()
            .flex_col()
            .child(
                div()
                    .flex_1()
                    .min_h_0()
                    .px(theme::px(cx, Token::PanelGap))
                    .child(group),
            )
            // The bottom bar: 16 on the panels' edge line; its centre stays empty for now.
            .child(
                div()
                    .flex_none()
                    .h(theme::px(cx, Token::BarH))
                    .px(sp(4.))
                    .flex()
                    .items_center()
                    .child(
                        div().flex_1().flex().justify_start().child(
                            IconButton::new(
                                "toggle-left",
                                if layout.left_open {
                                    IconName::ChevronsLeft
                                } else {
                                    IconName::ChevronsRight
                                },
                                left_label,
                            )
                            .on_click(move |window, cx| {
                                m1.update(cx, |s, cx| s.toggle(true, window, cx))
                            }),
                        ),
                    )
                    .child(
                        div().flex_1().flex().justify_end().child(
                            IconButton::new(
                                "toggle-right",
                                if layout.right_open {
                                    IconName::ChevronsRight
                                } else {
                                    IconName::ChevronsLeft
                                },
                                right_label,
                            )
                            .on_click(move |window, cx| {
                                m2.update(cx, |s, cx| s.toggle(false, window, cx))
                            }),
                        ),
                    ),
            )
    }
}
