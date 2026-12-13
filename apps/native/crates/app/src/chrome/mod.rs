//! The signed-in window's chrome (`app-chrome.tsx`): the top bar (the workspace switcher left,
//! the module tabs centred, New, Search, Report a bug, the bell and your avatar menu right; LC-3)
//! over the active module's panels shell, whose bottom bar holds Live, all driven by one module
//! table. A module is added by adding its
//! row here: the tab, its ⌘N by position, its permission and its panels layout follow. A module
//! not native yet still shows its tab and opens a quiet placeholder.

pub mod bar;

use std::sync::Arc;

use moduo_ui::primitives::{
    initials_of, DropdownMenu, MenuItem, MenuModel, MenuState, Overlays, PanelGroupState,
};
use moduo_ui::rune::{self, El, Tx};
use moduo_ui::text::{self, Family};
use moduo_ui::{icon, sp, style, theme, IconName, IconSize, Token};

use crate::live::view::Live;
use crate::live::LiveKind;
use crate::panels::{self, Layouts, PanelsHost};
use crate::tasks::slot::TasksSlot;
use crate::workspaces::{Access, Module, Workspace, WorkspaceState, WorkspaceStore};

/// One module of the app.
pub struct ModuleRow {
    /// The tab's key: its id (`module-tab-<key>`) and its panels layout.
    pub key: &'static str,
    /// The permission it follows; Home and Email follow none (`visibleModuleNavItems`).
    pub module: Option<Module>,
    /// The web app's path for it.
    pub href: &'static str,
    /// Built natively. Only native modules show a tab.
    pub native: bool,
    pub label: &'static str,
    pub icon: IconName,
}

const fn row(
    key: &'static str,
    module: Option<Module>,
    href: &'static str,
    native: bool,
    label: &'static str,
    icon: IconName,
) -> ModuleRow {
    ModuleRow {
        key,
        module,
        href,
        native,
        label,
        icon,
    }
}

/// The modules, in tab order (`app-chrome-constants.ts` baseModulesNavItems). ⌘1–7 follow the
/// visible ones.
pub const MODULES: &[ModuleRow] = &[
    row("home", None, "/", false, "Home", IconName::House),
    row(
        "notes",
        Some(Module::Notes),
        "/notes",
        false,
        "Notes",
        IconName::FileText,
    ),
    row(
        "tasks",
        Some(Module::Tasks),
        "/tasks",
        true,
        "Tasks",
        IconName::CheckSquare,
    ),
    row(
        "calendar",
        Some(Module::Calendar),
        "/calendar",
        false,
        "Calendar",
        IconName::Calendar,
    ),
    row("email", None, "/email", false, "Email", IconName::Mail),
    row(
        "contacts",
        Some(Module::Contacts),
        "/contacts",
        false,
        "Contacts",
        IconName::Contact,
    ),
    row(
        "chat",
        Some(Module::Chat),
        "/chat",
        false,
        "Chat",
        IconName::MessageSquare,
    ),
];

/// Who is signed in, for the avatar.
#[derive(Clone, Debug)]
pub struct Person {
    pub id: String,
    pub name: Option<String>,
    pub email: Option<String>,
}

impl Person {
    /// Two initials, from the name, else the email's local part (`app-chrome.tsx`).
    pub fn initials(&self) -> String {
        if let Some(n) = self
            .name
            .as_deref()
            .map(str::trim)
            .filter(|n| !n.is_empty())
        {
            return initials_of(n);
        }
        let local = self
            .email
            .as_deref()
            .unwrap_or("")
            .split('@')
            .next()
            .unwrap_or("");
        initials_of(&local.replace(['.', '_', '-'], " "))
    }

    /// The name, else the email.
    pub fn shown(&self) -> String {
        self.name
            .clone()
            .filter(|n| !n.trim().is_empty())
            .or(self.email.clone())
            .unwrap_or_default()
    }
}

/// "Acme workspace" shows as "Acme" (`workspace-switcher.tsx`).
pub fn workspace_label(name: &str) -> String {
    let trimmed = name.trim();
    match trimmed.to_lowercase().strip_suffix(" workspace") {
        Some(_) => {
            let cut = trimmed[..trimmed.len() - " workspace".len()].trim();
            if cut.is_empty() {
                trimmed.to_string()
            } else {
                cut.to_string()
            }
        }
        None => trimmed.to_string(),
    }
}

/// The chrome's state: the workspaces, who is signed in, the open tab and the module it holds.
pub struct Chrome {
    pub state: WorkspaceState,
    pub person: Person,
    store: Option<Arc<WorkspaceStore>>,
    /// The open tab's key.
    pub active: Option<&'static str>,
    /// The server holds this build read-only: nobody edits.
    read_only: bool,
    /// The Tasks module, while the open workspace grants it.
    pub tasks: Option<TasksSlot>,
    /// The tab opened on purpose (its tab or ⌘ number) whose first visit is still to be decided
    /// (`noteOpenedOnPurpose`). A link never notes it; it lapses once another tab opens first.
    pub visit_intent: Option<&'static str>,
}

impl Chrome {
    pub fn new(
        state: WorkspaceState,
        person: Person,
        store: Option<Arc<WorkspaceStore>>,
        read_only: bool,
    ) -> Self {
        let mut chrome = Self {
            state,
            person,
            store,
            active: None,
            read_only,
            tasks: None,
            visit_intent: None,
        };
        chrome.active = chrome.first_tab();
        chrome.mount_tasks();
        chrome
    }

    /// The open workspace.
    pub fn workspace(&self) -> &Workspace {
        self.state
            .selected
            .as_ref()
            .or(self.state.list.first())
            .expect("the chrome opens with a workspace")
    }

    /// The open module, when it is one with a permission.
    pub fn active_module(&self) -> Option<Module> {
        self.active_row().and_then(|r| r.module)
    }

    pub fn active_row(&self) -> Option<&'static ModuleRow> {
        let key = self.active?;
        MODULES.iter().find(|r| r.key == key)
    }

    /// The tab the window opens on: the first visible native module, else the first visible.
    fn first_tab(&self) -> Option<&'static str> {
        let visible = self.visible();
        visible
            .iter()
            .find(|r| r.native)
            .or(visible.first())
            .map(|r| r.key)
    }

    /// The tabs this person sees in the open workspace: every module they may open; one not native
    /// yet opens its placeholder.
    pub fn visible(&self) -> Vec<&'static ModuleRow> {
        let Some(ws) = self.state.selected.as_ref().or(self.state.list.first()) else {
            return Vec::new();
        };
        MODULES
            .iter()
            .filter(|r| r.module.is_none_or(|m| ws.access(m) != Access::None))
            .collect()
    }

    /// ⌘1–7: the n-th visible tab.
    pub fn open_nth(&mut self, n: usize) -> bool {
        match self.visible().get(n) {
            Some(row) => {
                self.open_on_purpose(row.key);
                true
            }
            None => false,
        }
    }

    /// A tab or its ⌘ number opens `key` on purpose (`noteOpenedOnPurposeAt`): its first-visit
    /// modal may open. Tasks reached this way from another tab is no longer "opened on a link".
    pub fn open_on_purpose(&mut self, key: &'static str) {
        if self.active != Some(key) {
            if let (Some(slot), true) = (self.tasks.as_mut(), key == "tasks") {
                slot.arrived_by_link = false;
            }
        }
        self.active = Some(key);
        self.visit_intent = Some(key);
    }

    /// Edit rights to Tasks here (a viewer sees write controls disabled); none in a read-only
    /// build.
    pub fn can_edit_tasks(&self) -> bool {
        !self.read_only
            && matches!(
                self.workspace().access(Module::Tasks),
                Access::Edit | Access::Admin
            )
    }

    /// The Tasks slot follows the open workspace: made when it grants Tasks, dropped when not.
    fn mount_tasks(&mut self) {
        let ws = self.workspace().clone();
        if ws.access(Module::Tasks) == Access::None {
            self.tasks = None;
            return;
        }
        let key = self
            .store
            .as_ref()
            .map(|s| s.task_key(&self.person.id, &ws.id))
            .unwrap_or_default();
        let can_edit = self.can_edit_tasks();
        match &mut self.tasks {
            Some(slot) => slot.open_workspace(&ws.id, key, can_edit),
            None => self.tasks = Some(TasksSlot::new(&ws.id, key, can_edit)),
        }
    }

    /// Opens another workspace, remembered as the last one.
    pub fn switch(&mut self, id: &str) -> bool {
        let Some(ws) = self.state.list.iter().find(|w| w.id == id).cloned() else {
            return false;
        };
        if let Some(store) = &self.store {
            let _ = store.select(&self.person.id, &ws.id);
        }
        self.state.selected = Some(ws);
        // A tab press meant for the workspace left behind decides nothing here.
        self.visit_intent = None;
        self.mount_tasks();
        if !self.visible().iter().any(|r| Some(r.key) == self.active) {
            self.active = self.first_tab();
        }
        true
    }
}

/// The chrome's surfaces, kept in the window state (menus need a plain lens to reach them).
#[derive(Default)]
pub struct ChromeUi {
    pub switcher: MenuState,
    pub avatar: MenuState,
    pub bell_open: bool,
    /// The Live capsule whose card is open.
    pub live_open: Option<LiveKind>,
    /// Log out was asked while this many changes wait: the warning is up.
    pub logout_warning: Option<usize>,
    /// The open module's panel group.
    pub panels: PanelGroupState,
    pub panels_for: Option<&'static str>,
}

/// What the chrome needs from the window state.
pub trait ChromeHost: PanelsHost + moduo_tasks_ui::TasksHost {
    fn chrome(&mut self) -> Option<&mut Chrome>;
    fn ui(&mut self) -> &mut ChromeUi;
    /// Changes kept on this device that have not synced yet.
    fn waiting(&self) -> usize;
    /// Log out, now (the warning, when there was one, has been answered).
    fn log_out(&mut self);
    /// "Not up to date" or Live's Try now was pressed: read the server again.
    fn retry_sync(&mut self);
    /// A Live agents row: open its task (`seen`: the report to quiet, Ready and Failed).
    fn open_live_task(&mut self, task_id: &str, seen: Option<String>, tx: &mut Tx);
    /// Live's Focus card: Open in Focus.
    fn open_focus(&mut self, tx: &mut Tx);
}

/// Log out, after a warning when changes still wait to sync.
pub fn ask_log_out<S: ChromeHost>(s: &mut S) {
    let waiting = s.waiting();
    if waiting == 0 {
        s.log_out();
    } else {
        s.ui().logout_warning = Some(waiting);
    }
}

fn switcher_lens<S: ChromeHost>(s: &mut S) -> &mut MenuState {
    &mut s.ui().switcher
}

fn switcher<S: ChromeHost>(c: &Chrome, ui: &ChromeUi, ov: &mut Overlays) -> El {
    let label = workspace_label(&c.workspace().name);
    // The workspace mark (`workspace-mark.tsx`): its first letter on a 28 px tile.
    let initial = label
        .trim()
        .chars()
        .next()
        .map_or("?".to_string(), |ch| ch.to_uppercase().collect());
    let mark = rune::el()
        .size(sp(7.0), sp(7.0))
        .center()
        .radius(theme::px(Token::RadiusMd))
        .border(1.0, theme::c(Token::Border))
        .fill(theme::c(Token::Muted))
        .child(text::styled(
            initial,
            text::font(Family::Sans, Token::TextXs, Token::FontWeightMedium),
            Token::MutedForeground,
        ));
    let trigger = style::state_layer(
        rune::row()
            .key("workspace-switcher")
            .label(label.clone())
            .role("button")
            .focusable(true)
            .center_y()
            .gap(sp(1.5))
            .min_w(0.0)
            .shrink()
            .h(theme::px(Token::CtrlH))
            .px(sp(2.0))
            .radius(theme::px(Token::RadiusMd))
            .child(mark)
            .child(
                text::styled(
                    label,
                    text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
                    Token::Foreground,
                )
                .truncate()
                .shrink()
                .min_w(0.0),
            )
            .child(icon::icon_in(
                IconName::ChevronDown,
                IconSize::Md,
                Token::MutedForeground,
            )),
        style::Tone::Quiet,
        false,
    );
    let current = c.workspace().id.clone();
    let mut items = vec![MenuItem::label(format!(
        "Workspaces  {}",
        crate::hotkeys::shown("workspace-switcher")
    ))];
    for ws in &c.state.list {
        let id = ws.id.clone();
        items.push(
            MenuItem::radio(
                format!("workspace-{}", ws.id),
                workspace_label(&ws.name),
                ws.id == current,
            )
            .on_select(move |s: &mut S| {
                if let Some(c) = s.chrome() {
                    c.switch(&id);
                }
            }),
        );
    }
    DropdownMenu::new(
        "workspace",
        trigger,
        MenuModel::new(items),
        &ui.switcher,
        switcher_lens::<S>,
    )
    .build(ov)
    // The name gives way first: the anchor shrinks, so the label truncates.
    .min_w(0.0)
    .shrink()
}

fn tab<S: ChromeHost>(row: &'static ModuleRow, active: bool) -> El {
    let fg = if active {
        Token::Foreground
    } else {
        Token::MutedForeground
    };
    let el = rune::row()
        .key(format!("module-tab-{}", row.key))
        .label(row.label)
        .role("tab")
        .a11y_selected(active)
        .focusable(true)
        .center_y()
        .gap(sp(2.0))
        .h(theme::px(Token::CtrlH))
        .px(sp(3.0))
        .radius(theme::px(Token::RadiusMd))
        .child(icon::icon_in(row.icon, IconSize::Sm, fg))
        .child(text::styled(
            row.label,
            text::font(Family::Sans, Token::TextSm, Token::FontWeightRegular),
            fg,
        ))
        .on_press(move |s: &mut S| {
            if let Some(c) = s.chrome() {
                c.open_on_purpose(row.key);
            }
        });
    style::state_layer(
        el,
        if active {
            style::Tone::Raised
        } else {
            style::Tone::Quiet
        },
        false,
    )
}

/// The signed-in window: the top bar over the open module's shell.
pub fn view<S: ChromeHost>(
    c: &Chrome,
    ui: &ChromeUi,
    live: &Live,
    layouts: &Layouts,
    ov: &mut Overlays,
) -> El {
    let visible = c.visible();
    let tabs: Vec<El> = visible
        .iter()
        .map(|r| tab::<S>(r, c.active == Some(r.key)))
        .collect();
    let left = rune::row()
        .key("top-bar-left")
        .label("Workspace")
        .grow(1.0)
        .min_w(0.0)
        .child(switcher::<S>(c, ui, ov));
    let center = rune::row()
        .key("top-bar-center")
        .center_y()
        .gap(sp(1.0))
        .children(tabs);
    // New, Search, Report a bug, the bell, you (LC-3): what's going on is Live, in the bottom bar.
    let right = rune::row()
        .key("top-bar-right")
        .label("Status")
        .center_y()
        .gap(sp(1.0))
        .child(crate::chrome::bar::new_button::<S>())
        .child(crate::chrome::bar::search_button::<S>())
        .child(crate::chrome::bar::report_bug_button::<S>())
        .child(crate::chrome::bar::bell::<S>(ui, ov))
        .child(crate::chrome::bar::avatar::<S>(
            &c.person,
            c.active_module() == Some(Module::Tasks),
            ui,
            ov,
        ));
    let bar = rune::row()
        .key("top-bar")
        .label("Workspace navigation")
        .w_full()
        .h(theme::px(Token::BarH))
        .px(sp(5.0))
        .center_y()
        .fill(theme::c(Token::Background))
        // The workspace leads; the tabs sit centred; the right cluster holds its place.
        .child(left)
        .child(center)
        .child(rune::row().grow(1.0).min_w(0.0).justify_end().child(right));
    let body = match c.active_row() {
        // No permission to any module (`permissions.tasks = none`): no tab, and say so.
        None => crate::signin::page(crate::signin::labelled(
            "tasks-unavailable",
            "Tasks unavailable",
            Token::TextSm,
            Token::MutedForeground,
        )),
        Some(row) => {
            let panes = match (&c.tasks, row.key) {
                (Some(slot), "tasks") => crate::tasks::slot::panes::<S>(slot, ov),
                _ => crate::chrome::bar::placeholder_panes::<S>(row),
            };
            // Beside a page's mode, Live goes compact.
            let live = crate::live::view::row::<S>(live, panes.mode.is_some(), ui, ov);
            panels::shell::<S>(row.key, layouts.get(row.key), &ui.panels, panes, live)
        }
    };
    crate::chrome::bar::logout_warning::<S>(ui, ov);
    rune::col()
        .key("signed-in")
        .w_full()
        .h_full()
        .child(bar)
        .child(rune::el().w_full().grow(1.0).min_h(0.0).child(body))
}
