//! The shell's shortcut registry (`lib/hotkeys/registry.ts`, `use-app-hotkeys.ts`,
//! `lib/shortcuts.ts`): one table of bindings, each with its scope, label and chords. Tasks keeps
//! its own table (`moduo_tasks_ui::keys`); the shortcuts sheet reads both.
//!
//! How a key reaches a binding on Rune (its README, "Key routing"):
//! - A scope is an element's `.on_key` handler: the right panel's for [`Scope::Panel`], the Tasks
//!   containers' for theirs. Rune bubbles from the focused element outward and stops at the first
//!   handler that returns true, so **the narrowest scope wins** and a handled key never reaches a
//!   wider one.
//! - [`Scope::Global`] is the window's `AppSpec::on_key`, which Rune runs last: for keys nothing
//!   focused handled, and for every key while nothing has focus.
//! - **Fields swallow plain keys.** A focused text field takes the keys it types, so they never
//!   reach a scope; a chord it passes up (⌘K) does, and [`global`] then fires only a binding
//!   marked `in_inputs`.
//!
//! macOS keeps ⌘H, ⌘M, ⌘Q, ⌘W and ⌃⌘F for the menu bar (NF-29), never this table.

use moduo_ui::rune::{Chord, KeyEvent};

/// Where a binding is live, widest first.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Scope {
    /// The whole window (the app chrome).
    Global,
    /// The right panel, while focus is in it.
    Panel,
}

/// What a shell shortcut does.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    Palette,
    Capture,
    NewItem,
    NewNote,
    Settings,
    WorkspaceSwitcher,
    Notifications,
    Help,
    /// ⌘1–7: the n-th visible module tab (0-based).
    Module(usize),
    PanelBack,
    /// ⌥1–9: the right panel's n-th view (0-based).
    PanelView(usize),
}

/// One shortcut. Chords are Rune's (`mod` is ⌘ on macOS, Ctrl elsewhere).
pub struct Binding {
    pub id: &'static str,
    pub scope: Scope,
    pub label: &'static str,
    pub keys: &'static [&'static str],
    pub action: Action,
    /// Fires from a text field too. Off by default.
    pub in_inputs: bool,
}

const fn b(
    id: &'static str,
    scope: Scope,
    label: &'static str,
    keys: &'static [&'static str],
    action: Action,
) -> Binding {
    Binding {
        id,
        scope,
        label,
        keys,
        action,
        in_inputs: false,
    }
}

use Action as A;
use Scope::{Global, Panel};

pub const BINDINGS: &[Binding] = &[
    // ⌘K and ⌘⇧K reach you mid-typing: search and capture are not text-editing keys.
    Binding {
        in_inputs: true,
        ..b("palette", Global, "Command palette", &["mod+k"], A::Palette)
    },
    Binding {
        in_inputs: true,
        ..b(
            "capture",
            Global,
            "Quick capture",
            &["mod+shift+k"],
            A::Capture,
        )
    },
    b("new-item", Global, "New item", &["mod+n"], A::NewItem),
    b("new-note", Global, "New note", &["mod+shift+n"], A::NewNote),
    b("settings", Global, "Settings", &["mod+,"], A::Settings),
    b(
        "workspace-switcher",
        Global,
        "Workspace switcher",
        &["mod+shift+w"],
        A::WorkspaceSwitcher,
    ),
    b(
        "notifications",
        Global,
        "Notifications",
        &["mod+/"],
        A::Notifications,
    ),
    b("help", Global, "Keyboard shortcuts", &["shift+/"], A::Help),
    b("module-1", Global, "Module 1", &["mod+1"], A::Module(0)),
    b("module-2", Global, "Module 2", &["mod+2"], A::Module(1)),
    b("module-3", Global, "Module 3", &["mod+3"], A::Module(2)),
    b("module-4", Global, "Module 4", &["mod+4"], A::Module(3)),
    b("module-5", Global, "Module 5", &["mod+5"], A::Module(4)),
    b("module-6", Global, "Module 6", &["mod+6"], A::Module(5)),
    b("module-7", Global, "Module 7", &["mod+7"], A::Module(6)),
    b(
        "panel.back",
        Panel,
        "Back out of the open item",
        &["escape"],
        A::PanelBack,
    ),
    b(
        "panel.view-1",
        Panel,
        "Panel view 1",
        &["alt+1"],
        A::PanelView(0),
    ),
    b(
        "panel.view-2",
        Panel,
        "Panel view 2",
        &["alt+2"],
        A::PanelView(1),
    ),
    b(
        "panel.view-3",
        Panel,
        "Panel view 3",
        &["alt+3"],
        A::PanelView(2),
    ),
    b(
        "panel.view-4",
        Panel,
        "Panel view 4",
        &["alt+4"],
        A::PanelView(3),
    ),
    b(
        "panel.view-5",
        Panel,
        "Panel view 5",
        &["alt+5"],
        A::PanelView(4),
    ),
    b(
        "panel.view-6",
        Panel,
        "Panel view 6",
        &["alt+6"],
        A::PanelView(5),
    ),
    b(
        "panel.view-7",
        Panel,
        "Panel view 7",
        &["alt+7"],
        A::PanelView(6),
    ),
    b(
        "panel.view-8",
        Panel,
        "Panel view 8",
        &["alt+8"],
        A::PanelView(7),
    ),
    b(
        "panel.view-9",
        Panel,
        "Panel view 9",
        &["alt+9"],
        A::PanelView(8),
    ),
];

/// The binding of an id, for a tooltip or the sheet.
pub fn find(id: &str) -> Option<&'static Binding> {
    BINDINGS.iter().find(|b| b.id == id)
}

/// Whether a key event is one of a binding's chords.
pub fn matches(binding: &Binding, ev: &KeyEvent) -> bool {
    binding
        .keys
        .iter()
        .filter_map(|k| Chord::parse(k).ok())
        .any(|c| c.matches(ev))
}

/// The binding a key event means in one scope. `in_field`: focus is in a text field, where only
/// `in_inputs` bindings fire.
pub fn lookup(scope: Scope, ev: &KeyEvent, in_field: bool) -> Option<&'static Binding> {
    BINDINGS
        .iter()
        .filter(|b| b.scope == scope && (b.in_inputs || !in_field))
        .find(|b| matches(b, ev))
}

/// The window-wide binding for a key that reached `AppSpec::on_key`.
pub fn global(ev: &KeyEvent, in_field: bool) -> Option<&'static Binding> {
    lookup(Scope::Global, ev, in_field)
}

/// A chord as people read it: "⌘⇧K" on macOS, "Ctrl Shift K" elsewhere (`shortcuts.ts`).
pub fn display(spec: &str, mac: bool) -> String {
    if spec == "shift+/" {
        return "?".into();
    }
    let parts: Vec<&str> = match spec.strip_suffix("++") {
        // A chord of the plus key itself.
        Some(rest) => rest.split('+').chain(["+"]).collect(),
        None => spec.split('+').collect(),
    };
    let Some((key, mods)) = parts.split_last() else {
        return String::new();
    };
    let mut out: Vec<String> = mods
        .iter()
        .map(|m| {
            match (*m, mac) {
                ("mod" | "cmd" | "super", true) => "⌘",
                ("mod" | "ctrl" | "cmd", false) => "Ctrl",
                ("ctrl", true) => "⌃",
                ("alt", true) => "⌥",
                ("alt", false) => "Alt",
                ("shift", true) => "⇧",
                ("shift", false) => "Shift",
                ("super", false) => "Super",
                (other, _) => other,
            }
            .to_string()
        })
        .collect();
    out.push(match *key {
        "escape" => "Esc".into(),
        "enter" => {
            if mac {
                "↵".into()
            } else {
                "Enter".into()
            }
        }
        "space" => "Space".into(),
        "up" => "↑".into(),
        "down" => "↓".into(),
        "left" => "←".into(),
        "right" => "→".into(),
        k => k.to_uppercase(),
    });
    out.join(if mac { "" } else { " " })
}

/// The first chord of a binding, as this platform shows it ("⌘⇧W").
pub fn shown(id: &str) -> String {
    find(id)
        .and_then(|b| b.keys.first())
        .map(|k| display(k, cfg!(target_os = "macos")))
        .unwrap_or_default()
}
