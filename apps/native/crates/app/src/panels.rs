//! The three-panel shell every module renders in (`feature-panels-shell.tsx`, `panel-events.ts`):
//! the left rail, the centre and the right panel, resizable (left at least 240, right at least
//! 280), with a bottom bar holding both toggles. Each module keeps its own sizes and open state in
//! `panels.json`; the layouts live in an app-level entity, so they survive the shell remounting on
//! boot and on a workspace switch. Density never changes the frame.

use std::collections::HashMap;
use std::path::Path;
use std::rc::Rc;

use moduo_ui::gpui::{
    div, prelude::*, px, AnyElement, AnyView, App, Context, Entity, FocusHandle, SharedString,
    Window,
};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{Button, ButtonSize, ButtonVariant, IconButton, Panel, PanelGroup};
use moduo_ui::space::sp;
use moduo_ui::theme;
use moduo_ui::tokens::Token;
use serde::{Deserialize, Serialize};

use crate::prefs::DeviceStore;

/// The left rail's floor.
pub const LEFT_MIN: f32 = 240.0; // design-literal: feature-panels-shell.tsx LEFT_MIN
/// The right panel's floor, so property values wrap instead of truncating.
pub const RIGHT_MIN: f32 = 280.0; // design-literal: feature-panels-shell.tsx RIGHT_MIN
/// What the web's 20% default lays out at the 1280 px opening width: the floor (measured, NV-7).
const LEFT_DEFAULT: f32 = LEFT_MIN;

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

/// What a bottom-bar tool asks the module for (`global-bottom-bar.tsx` GlobalTools).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BarAction {
    /// Search: the module's own search.
    Search,
    /// Quick capture: a quick add into the Inbox.
    Compose,
    /// Create new: the module's quick add.
    Create,
}

/// The bar's tools, each with its key (`shortcuts.ts` palette, capture, new-item on a Mac).
const TOOLS: [(BarAction, &str, IconName, &str, &str); 3] = [
    (
        BarAction::Search,
        "bar-search",
        IconName::Search,
        "Search",
        "⌘K",
    ),
    (
        BarAction::Compose,
        "bar-compose",
        IconName::SquarePen,
        "Quick capture",
        "⌘⇧K",
    ),
    (
        BarAction::Create,
        "bar-create",
        IconName::Plus,
        "Create new",
        "⌘N",
    ),
];

type OnBar = Rc<dyn Fn(BarAction, &mut Window, &mut App)>;
type Run = Rc<dyn Fn(&mut Window, &mut App)>;
type ModeOf = Rc<dyn Fn(&App) -> Option<BarMode>>;

/// One action of a bar mode: its label, then its key (`bottom-bar-mode.ts` BottomBarAction).
pub struct BarModeAction {
    pub id: SharedString,
    pub label: SharedString,
    pub key: SharedString,
    pub run: Run,
}

/// A page's mode (the Inbox's triage): its actions take the bar's centre in place of the tools.
pub struct BarMode {
    /// The toolbar's name ("Triage").
    pub label: SharedString,
    pub actions: Vec<BarModeAction>,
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
    on_bar: Option<OnBar>,
    mode: Option<ModeOf>,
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
            on_bar: None,
            mode: None,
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

    /// What the bar's Search, Quick capture and Create new open.
    pub fn on_bar(mut self, f: impl Fn(BarAction, &mut Window, &mut App) + 'static) -> Self {
        self.on_bar = Some(Rc::new(f));
        self
    }

    /// The page's bar mode, read on each render (the module notifies the shell when it changes).
    pub fn with_mode(mut self, f: impl Fn(&App) -> Option<BarMode> + 'static) -> Self {
        self.mode = Some(Rc::new(f));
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
        let mode = self.mode.as_ref().and_then(|f| f(cx));
        let middle = match mode {
            Some(mode) => mode_row(mode, cx),
            None => tools(self.on_bar.clone(), cx),
        };
        div()
            .size_full()
            .flex()
            .flex_col()
            // The panels sit 16 in from the window (`feature-panels-shell.tsx` px-4).
            .child(div().flex_1().min_h_0().px(sp(4.)).child(group))
            // The bottom bar: 16 on the panels' edge line; the tools, or a page's mode, centred.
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
                    .child(middle)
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

/// Search · Quick capture · Create new, each with its key (`global-bottom-bar.tsx` GlobalTools).
fn tools(on_bar: Option<OnBar>, cx: &App) -> AnyElement {
    let row = div()
        .id("bar-tools")
        .aria_label("Global actions")
        .h(theme::px(cx, Token::BarH))
        .flex()
        .items_center()
        .justify_center()
        .gap(sp(2.));
    row.children(TOOLS.into_iter().map(|(action, id, icon, label, key)| {
        let on_bar = on_bar.clone();
        IconButton::new(id, icon, label)
            .hint(key)
            .quiet(true)
            .on_click(move |window, cx| {
                if let Some(f) = &on_bar {
                    f(action, window, cx);
                }
            })
    }))
    .into_any_element()
}

/// A page's mode: its actions with their keys, a quiet dot between (`global-bottom-bar.tsx` ModeRow).
fn mode_row(mode: BarMode, cx: &App) -> AnyElement {
    let dot = theme::color(cx, Token::SubtleForeground);
    let mut row = div()
        .id("bar-mode")
        .aria_label(mode.label)
        .h(theme::px(cx, Token::BarH))
        .flex()
        .items_center()
        .justify_center()
        .gap(sp(1.));
    for (i, action) in mode.actions.into_iter().enumerate() {
        if i > 0 {
            row = row.child(div().text_color(dot).child("·"));
        }
        let run = action.run;
        row = row.child(
            Button::new(
                SharedString::from(format!("bar-mode-{}", action.id)),
                action.label,
            )
            .variant(ButtonVariant::Ghost)
            .size(ButtonSize::Sm)
            .quiet(true)
            .kbd(action.key)
            .on_click(move |window, cx| run(window, cx)),
        );
    }
    row.into_any_element()
}
