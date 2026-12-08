//! The three-panel shell every module renders in (`feature-panels-shell.tsx`, `panel-events.ts`):
//! the left rail, the centre and the right panel, resizable (left at least 240, right at least
//! 280), with a bottom bar holding both toggles. Each module keeps its own sizes and open state in
//! `panels.json`; the layouts live in the window state, so they survive the shell being built
//! again on a workspace switch. Density never changes the frame.

use std::collections::HashMap;
use std::path::Path;

use moduo_ui::primitives::{
    Button, ButtonSize, ButtonVariant, IconButton, Panel, PanelGroup, PanelGroupState, Press,
};
use moduo_ui::rune::{self, El, Tx};
use moduo_ui::text;
use moduo_ui::{sp, theme, IconName, Token};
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
    /// None: in memory only (a scene, a test).
    store: Option<DeviceStore<HashMap<String, PanelLayout>>>,
    all: HashMap<String, PanelLayout>,
}

impl Layouts {
    /// No file: layouts for a test or a scene, never saved.
    pub fn in_memory() -> Self {
        Self {
            store: None,
            all: HashMap::new(),
        }
    }

    pub fn new(data_dir: &Path) -> Self {
        let store = DeviceStore::new(data_dir.join("panels.json"));
        let all = store.load();
        Self {
            store: Some(store),
            all,
        }
    }

    pub fn get(&self, module: &str) -> PanelLayout {
        let mut l = self.all.get(module).copied().unwrap_or_default();
        l.left = l.left.max(LEFT_MIN);
        l.right = l.right.max(RIGHT_MIN);
        l
    }

    pub fn change(&mut self, module: &str, f: impl FnOnce(&mut PanelLayout)) {
        let mut l = self.get(module);
        f(&mut l);
        self.all.insert(module.to_string(), l);
        if let Some(Err(e)) = self.store.as_ref().map(|s| s.save(&self.all)) {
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

/// The bar's tools: action, key, icon, label and the binding whose chord the label shows.
const TOOLS: [(BarAction, &str, IconName, &str, &str); 3] = [
    (
        BarAction::Search,
        "bar-search",
        IconName::Search,
        "Search",
        "palette",
    ),
    (
        BarAction::Compose,
        "bar-compose",
        IconName::SquarePen,
        "Quick capture",
        "capture",
    ),
    (
        BarAction::Create,
        "bar-create",
        IconName::Plus,
        "Create new",
        "new-item",
    ),
];

/// One action of a bar mode: its label, then its key (`bottom-bar-mode.ts` BottomBarAction).
pub struct BarModeAction {
    pub id: String,
    pub label: String,
    pub key: String,
    pub press: Press,
}

/// A page's mode (the Inbox's triage): its actions take the bar's centre in place of the tools.
pub struct BarMode {
    /// The toolbar's name ("Triage").
    pub label: String,
    pub actions: Vec<BarModeAction>,
}

/// What the shell needs from the window state it is drawn in.
pub trait PanelsHost: 'static {
    fn layouts(&mut self) -> &mut Layouts;
    fn panel_group(&mut self) -> &mut PanelGroupState;
    /// A bottom-bar tool was pressed.
    fn bar(&mut self, action: BarAction, tx: &mut Tx);
}

/// The panels' ids in the group state: `<module>-left`, `-center`, `-right`.
pub fn panel_id(module: &str, which: &str) -> String {
    format!("{module}-{which}")
}

/// A group state seeded with a module's remembered widths.
pub fn group_state(module: &str, layout: &PanelLayout) -> PanelGroupState {
    PanelGroupState::with_sizes([
        (panel_id(module, "left"), layout.left),
        (panel_id(module, "right"), layout.right),
    ])
}

/// What one module's shell shows: its three panes and, while a page has one, its bar mode.
pub struct Panes {
    pub left: El,
    pub center: El,
    pub right: El,
    pub mode: Option<BarMode>,
}

/// The pane's 1 px border. CSS puts padding inside the border; Rune's padding starts at the
/// outer edge, so a padded pane adds this to keep its content where the web's sits.
const PANE_BORDER: f32 = 1.0; // design-literal: the CSS border width (1px)

fn pane(key: &'static str, label: &'static str, child: El) -> El {
    rune::col()
        .key(key)
        .label(label)
        .w_full()
        .h_full()
        .min_h(0.0)
        .min_w(0.0)
        .clip_rounded(theme::px(Token::RadiusXl))
        .radius(theme::px(Token::RadiusXl))
        .border(PANE_BORDER, theme::c(Token::Border))
        .fill(theme::c(Token::Card))
        .child(child)
}

fn toggle<S: PanelsHost>(module: &'static str, left: bool) -> impl Fn(&mut S, &mut Tx) + 'static {
    move |s: &mut S, tx: &mut Tx| {
        let l = s.layouts();
        if left {
            l.toggle_left(module);
        } else {
            l.toggle_right(module);
        }
        // The centre takes focus, so keys keep a home.
        tx.focus("panel-center", false);
    }
}

/// One module's shell: the panel group above the bottom bar.
pub fn shell<S: PanelsHost>(
    module: &'static str,
    layout: PanelLayout,
    group: &PanelGroupState,
    panes: Panes,
) -> El {
    let Panes {
        left,
        center,
        right,
        mode,
    } = panes;
    let center = pane("panel-center", "Centre", center).focusable(true);
    let group = PanelGroup::new(format!("{module}-panels"), group, |s: &mut S| {
        s.panel_group()
    })
    .panel(
        Panel::new(panel_id(module, "left"))
            .size(layout.left)
            .min(LEFT_MIN)
            .visible(layout.left_open)
            .child(
                pane("panel-left", "Left panel", left)
                    .padding(theme::px(Token::PanelPad) + PANE_BORDER),
            ),
    )
    // `main`, not `center`: the module's own centre is keyed `<module>-center`.
    .panel(Panel::new(panel_id(module, "main")).child(center))
    .panel(
        Panel::new(panel_id(module, "right"))
            .size(layout.right)
            .min(RIGHT_MIN)
            .visible(layout.right_open)
            .child(
                pane("panel-right", "Right panel", right)
                    .padding(theme::px(Token::PanelPad) + PANE_BORDER),
            ),
    )
    .on_resize(move |s: &mut S, widths: &[f32]| {
        let cur = s.layouts().get(module);
        let left = match (cur.left_open, widths.first()) {
            (true, Some(w)) => *w,
            _ => cur.left,
        };
        let right = match (cur.right_open, widths.last()) {
            (true, Some(w)) => *w,
            _ => cur.right,
        };
        s.layouts().set_sizes(module, left, right);
    })
    .build();
    let (left_icon, left_label) = if layout.left_open {
        (IconName::ChevronsLeft, "Collapse left panel")
    } else {
        (IconName::ChevronsRight, "Expand left panel")
    };
    let (right_icon, right_label) = if layout.right_open {
        (IconName::ChevronsRight, "Collapse right panel")
    } else {
        (IconName::ChevronsLeft, "Expand right panel")
    };
    let middle = match mode {
        Some(mode) => mode_row(mode),
        None => tools::<S>(),
    };
    let bar = rune::row()
        .key("bottom-bar")
        .h(theme::px(Token::BarH))
        .w_full()
        .px(sp(4.0))
        .center_y()
        .child(
            rune::row().grow(1.0).w_fit().child(
                IconButton::new(left_icon, left_label)
                    .key("toggle-left")
                    .on_press_tx(toggle::<S>(module, true))
                    .build(),
            ),
        )
        .child(middle)
        .child(
            rune::row().grow(1.0).justify_end().child(
                IconButton::new(right_icon, right_label)
                    .key("toggle-right")
                    .on_press_tx(toggle::<S>(module, false))
                    .build(),
            ),
        );
    rune::col()
        .key("panels-shell")
        .w_full()
        .h_full()
        .min_h(0.0)
        // The panels sit 16 in from the window (`feature-panels-shell.tsx` px-4).
        .child(
            rune::el()
                .grow(1.0)
                .min_h(0.0)
                .w_full()
                .px(sp(4.0))
                .child(group),
        )
        .child(bar)
}

/// Search · Quick capture · Create new, each with its key (`global-bottom-bar.tsx` GlobalTools).
fn tools<S: PanelsHost>() -> El {
    rune::row()
        .key("bar-tools")
        .label("Global actions")
        .h(theme::px(Token::BarH))
        .center_y()
        .gap(sp(2.0))
        .children(
            TOOLS
                .into_iter()
                .map(|(action, key, icon, label, binding)| {
                    IconButton::new(icon, label)
                        .key(key)
                        .hint(crate::hotkeys::shown(binding))
                        .quiet(true)
                        .on_press_tx(move |s: &mut S, tx: &mut Tx| s.bar(action, tx))
                        .build()
                        // `h-8 w-8`: the bar's tools are full control height.
                        .size(theme::px(Token::CtrlH), theme::px(Token::CtrlH))
                }),
        )
}

/// A page's mode: its actions with their keys, a quiet dot between (`global-bottom-bar.tsx`).
fn mode_row(mode: BarMode) -> El {
    let mut row = rune::row()
        .key("bar-mode")
        .label(mode.label)
        .h(theme::px(Token::BarH))
        .center_y()
        .gap(sp(1.0));
    for (i, action) in mode.actions.into_iter().enumerate() {
        if i > 0 {
            row = row.child(text::styled(
                "·",
                text::font(
                    moduo_ui::Family::Sans,
                    Token::TextSm,
                    Token::FontWeightRegular,
                ),
                Token::SubtleForeground,
            ));
        }
        row = row.child(
            Button::new(action.label)
                .key(format!("bar-mode-{}", action.id))
                .variant(ButtonVariant::Ghost)
                .size(ButtonSize::Sm)
                .quiet(true)
                .kbd(action.key)
                .press(action.press)
                .build(),
        );
    }
    row
}
