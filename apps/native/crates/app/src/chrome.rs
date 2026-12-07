//! The signed-in window's chrome (`app-chrome.tsx`): the top bar (the workspace switcher, the
//! module tabs, the sync-status slot and the avatar menu) and the macOS menu, all driven by one
//! module table. A module is added by adding its row here: the tab, its ⌘N by position, its
//! permission and its panels layout follow.

use std::cell::Cell;
use std::rc::Rc;
use std::sync::Arc;

use moduo_ui::gpui::{
    self, actions, div, prelude::*, App, Context, ElementId, EventEmitter, FocusHandle, KeyBinding,
    Menu, MenuItem as OsMenuItem, OsAction, SharedString, Window,
};
use moduo_ui::gpui::{AnyView, Entity};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::primitives::{dropdown, edit, initials_of, MenuItem, MenuModel};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;
use moduo_ui::tokens::Token;

use crate::hotkeys;
use crate::workspaces::{Module, Workspace, WorkspaceState, WorkspaceStore};

/// One module of the app.
pub struct ModuleRow {
    /// The tab's key: its id (`module-tab-<key>`) and its panels layout.
    pub key: &'static str,
    /// The permission it follows; Home and Email follow none (`visibleModuleNavItems`).
    pub module: Option<Module>,
    /// The web app's path for it.
    pub href: &'static str,
    /// Built natively; the others open the placeholder.
    pub native: bool,
    pub label: &'static str,
    pub icon: IconName,
    /// The panels layout the module opens with (NF-30 keys persisted sizes by it).
    pub panels: &'static str,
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
        panels: key,
    }
}

/// Who is signed in, for the avatar.
#[derive(Clone, Debug)]
pub struct Person {
    pub id: String,
    pub name: Option<String>,
    pub email: Option<String>,
}

impl Person {
    /// Two initials, from the name, else the email's local part (`app-chrome.tsx`).
    fn initials(&self) -> String {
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
}

#[derive(Clone, Debug)]
pub enum ChromeEvent {
    /// Another workspace opened.
    Switched(Workspace),
    /// Log out (from the avatar menu; never waits on a fetch).
    LogOut,
}

pub struct Chrome {
    state: WorkspaceState,
    person: Person,
    store: Option<Arc<WorkspaceStore>>,
    /// The open tab's key.
    active: Option<&'static str>,
    switcher: Rc<Cell<bool>>,
    focus: FocusHandle,
    shell: Option<(&'static str, Entity<crate::panels::PanelsShell>)>,
    /// The Tasks module's frame, held while the chrome is (its store runs for the session).
    tasks: Option<Entity<crate::tasks_frame::TasksFrame>>,
    /// The placeholder drawn without a panels shell, kept per tab.
    placeholder: Option<(&'static str, Entity<crate::chrome_bar::ModulePlaceholder>)>,
}

impl EventEmitter<ChromeEvent> for Chrome {}

/// "Acme workspace" shows as "Acme" (`workspace-switcher.tsx`).
fn workspace_label(name: &str) -> String {
    let trimmed = name.trim();
    let lower = trimmed.to_lowercase();
    match lower.strip_suffix(" workspace") {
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

impl Chrome {
    pub fn new(
        state: WorkspaceState,
        person: Person,
        store: Option<Arc<WorkspaceStore>>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Self {
        // The signed-in page holds focus when nothing in it does, so its shortcuts always reach it.
        let focus = cx.focus_handle();
        let f = focus.clone();
        window.defer(cx, move |window, cx| {
            if window.focused(cx).is_none() {
                f.focus(window, cx);
            }
        });
        let mut chrome = Self {
            state,
            person,
            store,
            active: None,
            switcher: Rc::new(Cell::new(false)),
            focus,
            shell: None,
            tasks: None,
            placeholder: None,
        };
        chrome.active = chrome.first_tab();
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

    /// The open tab's key ("tasks", "notes").
    pub fn active_tab(&self) -> Option<&'static str> {
        self.active
    }

    fn active_row(&self) -> Option<&'static ModuleRow> {
        let key = self.active?;
        MODULES.iter().find(|r| r.key == key)
    }

    /// The tab the window opens on: the first native one, else the first.
    fn first_tab(&self) -> Option<&'static str> {
        let visible = self.visible();
        visible
            .iter()
            .find(|r| r.native)
            .or(visible.first())
            .map(|r| r.key)
    }

    /// The rows this person sees in the open workspace.
    fn visible(&self) -> Vec<&'static ModuleRow> {
        let Some(ws) = self.state.selected.as_ref().or(self.state.list.first()) else {
            return Vec::new();
        };
        MODULES
            .iter()
            .filter(|r| {
                r.module
                    .is_none_or(|m| ws.access(m) != crate::workspaces::Access::None)
            })
            .collect()
    }

    fn open_nth(&mut self, n: usize, cx: &mut Context<Self>) {
        if let Some(row) = self.visible().get(n) {
            self.active = Some(row.key);
            cx.notify();
        }
    }

    fn switch(&mut self, id: &str, cx: &mut Context<Self>) {
        let Some(ws) = self.state.list.iter().find(|w| w.id == id).cloned() else {
            return;
        };
        if let Some(store) = &self.store {
            let _ = store.select(&self.person.id, &ws.id);
        }
        self.state.selected = Some(ws.clone());
        if ws.access(Module::Tasks) == crate::workspaces::Access::None {
            // No Tasks here: no store opens for it; the frame is made again if access returns.
            self.tasks = None;
            if matches!(self.shell, Some(("tasks", _))) {
                self.shell = None;
            }
        } else if let Some(frame) = &self.tasks {
            let id = ws.id.clone();
            let can_edit = can_edit_tasks(&ws, cx);
            let key = self.task_key(&id);
            frame.update(cx, |f, cx| {
                f.open_workspace(&id, cx);
                f.opener_mut().set_task_key(&id, key);
                f.set_can_edit(can_edit, cx);
            });
        }
        if !self.visible().iter().any(|r| Some(r.key) == self.active) {
            self.active = self.first_tab();
        }
        cx.emit(ChromeEvent::Switched(ws));
        cx.notify();
    }

    /// The active module's panels shell, made once per module switch, when the app holds layouts.
    fn shell_for_active(
        &mut self,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Option<Entity<crate::panels::PanelsShell>> {
        let row = self.active_row()?;
        if let Some((m, shell)) = &self.shell {
            if *m == row.key {
                return Some(shell.clone());
            }
        }
        let layouts = cx.try_global::<crate::panels::SharedLayouts>()?.0.clone();
        let key = row.panels;
        let (left, center) = if row.native {
            self.tasks_panes(cx)
        } else {
            Self::placeholder_panes(row, cx)
        };
        let tasks = self.tasks.as_ref().filter(|_| row.native);
        let right = tasks.map(|f| crate::tasks_places::detail_host(f, cx));
        let bar_frame = tasks.cloned();
        let shell = cx.new(|cx| {
            let shell = crate::panels::PanelsShell::new(key, layouts, window, cx);
            let shell = match &bar_frame {
                Some(f) => crate::tasks_bar::attach(shell, f, cx),
                None => shell,
            };
            let shell = shell.with_panes(left, center);
            match right {
                Some(r) => shell.with_right(r),
                None => shell,
            }
        });
        self.shell = Some((row.key, shell.clone()));
        Some(shell)
    }

    /// A module that is not native yet: an empty rail and the placeholder in the centre.
    fn placeholder_panes(row: &'static ModuleRow, cx: &mut Context<Self>) -> (AnyView, AnyView) {
        let left = cx.new(|_| crate::chrome_bar::EmptyPane);
        let center = cx.new(|_| Self::placeholder(row));
        (left.into(), center.into())
    }

    fn placeholder(row: &'static ModuleRow) -> crate::chrome_bar::ModulePlaceholder {
        crate::chrome_bar::ModulePlaceholder {
            label: row.label,
            icon: row.icon,
            href: row.href,
        }
    }

    /// The Tasks rail and centre, over one frame made once.
    fn tasks_panes(&mut self, cx: &mut Context<Self>) -> (AnyView, AnyView) {
        let frame = match &self.tasks {
            Some(f) => f.clone(),
            None => {
                let (user, ws) = (self.person.id.clone(), self.workspace().id.clone());
                let can_edit = can_edit_tasks(self.workspace(), cx);
                let key = self.task_key(&ws);
                let f = cx.new(|cx| {
                    let mut f = crate::tasks_frame::TasksFrame::new(&user, &ws, cx);
                    f.opener_mut().set_task_key(&ws, key);
                    f.set_can_edit(can_edit, cx);
                    f
                });
                self.tasks = Some(f.clone());
                f
            }
        };
        let f2 = frame.clone();
        let left = cx.new(|cx| crate::tasks_frame::RailPane::new(frame, cx));
        let center = cx.new(|cx| crate::tasks_frame::CenterPane::new(f2, cx));
        (left.into(), center.into())
    }

    /// A workspace's task key as last read: the frame's links open a handle from it (NT-55).
    fn task_key(&self, ws: &str) -> crate::workspaces::TaskKey {
        self.store
            .as_ref()
            .map(|s| s.task_key(&self.person.id, ws))
            .unwrap_or_default()
    }

    /// The Tasks frame, once the module has opened.
    pub fn tasks_frame(&self) -> Option<&Entity<crate::tasks_frame::TasksFrame>> {
        self.tasks.as_ref()
    }

    fn switcher(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let label: SharedString = workspace_label(&self.workspace().name).into();
        // The workspace mark (`workspace-mark.tsx`): its first letter on a 28 px tile.
        let initial = label
            .trim()
            .chars()
            .next()
            .map_or("?".to_string(), |c| c.to_uppercase().collect());
        let mark = text::font(
            div()
                .flex()
                .flex_none()
                .items_center()
                .justify_center()
                .size(sp(7.))
                .rounded(theme::px(cx, Token::RadiusMd))
                .border_1()
                .border_color(theme::color(cx, Token::Border))
                .bg(theme::color(cx, Token::Muted))
                .text_color(theme::color(cx, Token::MutedForeground))
                .child(initial),
            Family::Sans,
            Token::TextXs,
            Token::FontWeightMedium,
            cx,
        );
        let trigger = text::font(
            moduo_ui::findable(div().id("workspace-switcher").aria_label(label.clone()))
                .flex()
                .items_center()
                .gap(sp(1.5))
                .min_w_0()
                .h(theme::px(cx, Token::CtrlH))
                .px(sp(2.))
                .rounded(theme::px(cx, Token::RadiusMd))
                .hover(|s| s.bg(theme::color(cx, Token::StateHover)))
                .text_color(theme::color(cx, Token::Foreground))
                .child(mark)
                .child(div().min_w_0().child(text::Label::new(label).truncate()))
                .child(Icon::new(IconName::ChevronDown).size(IconSize::Md)),
            Family::Sans,
            Token::TextSm,
            Token::FontWeightRegular,
            cx,
        );
        let me = cx.entity();
        let list = self.state.list.clone();
        let current = self.workspace().id.clone();
        let shortcut = hotkeys::find("workspace-switcher")
            .map(|b| hotkeys::display(b.keys[0], cfg!(target_os = "macos")))
            .unwrap_or_default();
        div().min_w_0().flex().child(
            dropdown("workspace-menu", trigger, move |_, _| {
                let mut items = vec![MenuItem::label(format!("Workspaces  {shortcut}"))];
                for ws in &list {
                    let (me, id) = (me.clone(), ws.id.clone());
                    items.push(
                        MenuItem::radio(
                            format!("workspace-{}", ws.id),
                            workspace_label(&ws.name),
                            ws.id == current,
                        )
                        .on_select(move |_, cx| me.update(cx, |c, cx| c.switch(&id, cx))),
                    );
                }
                MenuModel::new(items)
            })
            .toggle_on(self.switcher.clone()),
        )
    }

    fn tab(&self, row: &'static ModuleRow, cx: &mut Context<Self>) -> impl IntoElement {
        let active = self.active == Some(row.key);
        let me = cx.entity();
        text::font(
            moduo_ui::findable(
                div()
                    .id(ElementId::Name(format!("module-tab-{}", row.key).into()))
                    .aria_label(row.label)
                    .aria_selected(active)
                    .on_click(move |_, _, cx| {
                        me.update(cx, |c, cx| {
                            c.active = Some(row.key);
                            cx.notify();
                        })
                    }),
            )
            .flex()
            .items_center()
            .gap(sp(2.))
            .h(theme::px(cx, Token::CtrlH))
            .px(sp(3.))
            .rounded(theme::px(cx, Token::RadiusMd))
            .cursor_pointer()
            .text_color(theme::color(
                cx,
                if active {
                    Token::Foreground
                } else {
                    Token::MutedForeground
                },
            ))
            .when(active, |el| el.bg(theme::color(cx, Token::StateActive)))
            .when(!active, |el| {
                el.hover(|s| {
                    s.bg(theme::color(cx, Token::StateHover))
                        .text_color(theme::color(cx, Token::Foreground))
                })
            })
            .child(Icon::new(row.icon).size(IconSize::Sm))
            .child(text::Label::new(row.label)),
            Family::Sans,
            Token::TextSm,
            Token::FontWeightRegular,
            cx,
        )
    }

    /// Log out, after a warning when changes still wait to sync.
    fn ask_log_out(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let waiting = cx
            .try_global::<crate::session::DeviceDataRegistry>()
            .map_or(0, |d| d.waiting(&self.person.id));
        if waiting == 0 {
            cx.emit(ChromeEvent::LogOut);
            return;
        }
        let me = cx.entity();
        moduo_ui::primitives::open_alert(
            window,
            cx,
            moduo_ui::primitives::AlertDialog::new("logout-warning")
                .title(crate::session::waiting_message(waiting))
                .description(crate::session::WAITING_DETAIL)
                .action("Log out anyway")
                .cancel("Stay signed in")
                .on_action(move |window, cx| {
                    let me = me.clone();
                    window.defer(cx, move |_, cx| {
                        me.update(cx, |_, cx| cx.emit(ChromeEvent::LogOut))
                    });
                }),
        );
    }

    fn avatar(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let trigger = text::font(
            moduo_ui::findable(
                div()
                    .id("avatar-menu")
                    .aria_label("Your status and settings"),
            )
            .flex()
            .flex_none()
            .items_center()
            .justify_center()
            .size(theme::px(cx, Token::CtrlH))
            .rounded(theme::px(cx, Token::AvatarRadius).min(theme::px(cx, Token::CtrlH) / 2.))
            .border_1()
            .border_color(theme::color(cx, Token::Border))
            .bg(theme::color(cx, Token::Muted))
            .text_color(theme::color(cx, Token::MutedForeground))
            .hover(|s| s.bg(theme::color(cx, Token::Accent)))
            .cursor_pointer()
            .child(self.person.initials()),
            Family::Sans,
            Token::TextXs,
            Token::FontWeightRegular,
            cx,
        );
        let me = cx.entity();
        let who = self
            .person
            .name
            .clone()
            .filter(|n| !n.trim().is_empty())
            .or(self.person.email.clone())
            .unwrap_or_default();
        dropdown("avatar", trigger, move |_, _| {
            let me = me.clone();
            MenuModel::new(vec![
                MenuItem::label(who.clone()),
                MenuItem::separator(),
                MenuItem::action("log-out", "Log out")
                    .icon(IconName::LogOut)
                    .on_select(move |window, cx| {
                        let me = me.clone();
                        window.defer(cx, move |window, cx| {
                            me.update(cx, |c, cx| c.ask_log_out(window, cx))
                        });
                    }),
            ])
        })
    }
}

impl Render for Chrome {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let shell = self.shell_for_active(window, cx);
        // A module not native yet, with no panels shell to hold it (tests): the placeholder alone.
        let placeholder = shell
            .is_none()
            .then(|| self.active_row().filter(|r| !r.native))
            .flatten()
            .map(|r| match &self.placeholder {
                Some((k, p)) if *k == r.key => p.clone(),
                _ => {
                    let p = cx.new(|_| Self::placeholder(r));
                    self.placeholder = Some((r.key, p.clone()));
                    p
                }
            });
        // No permission to any module (`permissions.tasks = none`): no tab, and say so.
        let unavailable = self.visible().is_empty().then(|| {
            moduo_ui::findable(
                div()
                    .id("tasks-unavailable")
                    .aria_label("Tasks unavailable"),
            )
            .size_full()
            .flex()
            .items_center()
            .justify_center()
            .text_color(theme::color(cx, Token::MutedForeground))
            .child("Tasks unavailable")
        });
        let tabs: Vec<_> = self
            .visible()
            .into_iter()
            .map(|r| self.tab(r, cx))
            .collect();
        let switcher = self.switcher(cx);
        let avatar = self.avatar(cx);
        let bar = moduo_ui::findable(div().id("top-bar").aria_label("Workspace navigation"))
            .w_full()
            .flex_none()
            .h(theme::px(cx, Token::BarH))
            .px(sp(5.))
            .flex()
            .items_center()
            .bg(theme::color(cx, Token::Background))
            // The workspace leads; the tabs sit centred; the right cluster holds its place.
            .child(
                moduo_ui::findable(div().id("top-bar-left").aria_label("Workspace"))
                    .flex_1()
                    .min_w_0()
                    .overflow_hidden()
                    .flex()
                    .justify_start()
                    .child(switcher),
            )
            .child(
                div()
                    .id("top-bar-center")
                    .flex_none()
                    .flex()
                    .items_center()
                    .gap(sp(1.))
                    .children(tabs),
            )
            .child(
                div().flex_1().min_w_0().flex().justify_end().child(
                    moduo_ui::findable(div().id("top-bar-right").aria_label("Status"))
                        .flex()
                        .items_center()
                        .gap(sp(1.))
                        // The Tasks store's sync status (NT-8): empty while all is sent.
                        .child(crate::sync_status::element(cx))
                        .child(crate::chrome_bar::help(cx))
                        .child(crate::chrome_bar::bell(cx))
                        .child(avatar),
                ),
            );
        div()
            .id("signed-in")
            .key_context(hotkeys::Scope::Global.context())
            .track_focus(&self.focus)
            .size_full()
            .flex()
            .flex_col()
            .on_action(cx.listener(|c, _: &hotkeys::WorkspaceSwitcher, _, cx| {
                c.switcher.set(true);
                cx.notify();
            }))
            .on_action(cx.listener(|c, _: &hotkeys::Module1, _, cx| c.open_nth(0, cx)))
            .on_action(cx.listener(|c, _: &hotkeys::Module2, _, cx| c.open_nth(1, cx)))
            .on_action(cx.listener(|c, _: &hotkeys::Module3, _, cx| c.open_nth(2, cx)))
            .on_action(cx.listener(|c, _: &hotkeys::Module4, _, cx| c.open_nth(3, cx)))
            .on_action(cx.listener(|c, _: &hotkeys::Module5, _, cx| c.open_nth(4, cx)))
            .on_action(cx.listener(|c, _: &hotkeys::Module6, _, cx| c.open_nth(5, cx)))
            .on_action(cx.listener(|c, _: &hotkeys::Module7, _, cx| c.open_nth(6, cx)))
            .child(bar)
            .child(
                div()
                    .flex_1()
                    .min_h_0()
                    .children(shell)
                    .children(placeholder)
                    .children(unavailable),
            )
    }
}

actions!(
    moduo_app,
    [
        Quit,
        Hide,
        HideOthers,
        ShowAll,
        CloseWindow,
        Minimize,
        Zoom,
        ToggleFullScreen
    ]
);

/// The macOS menu bar (`src-tauri/src/lib.rs` `build_app_menu`).
pub fn app_menus() -> Vec<Menu> {
    vec![
        Menu::new("Moduo").items([
            OsMenuItem::action("Hide Moduo", Hide),
            OsMenuItem::action("Hide Others", HideOthers),
            OsMenuItem::action("Show All", ShowAll),
            OsMenuItem::separator(),
            OsMenuItem::action("Quit Moduo", Quit),
        ]),
        Menu::new("File").items([OsMenuItem::action("Close Window", CloseWindow)]),
        Menu::new("Edit").items([
            OsMenuItem::os_action("Undo", edit::Undo, OsAction::Undo),
            OsMenuItem::os_action("Redo", edit::Redo, OsAction::Redo),
            OsMenuItem::separator(),
            OsMenuItem::os_action("Cut", edit::Cut, OsAction::Cut),
            OsMenuItem::os_action("Copy", edit::Copy, OsAction::Copy),
            OsMenuItem::os_action("Paste", edit::Paste, OsAction::Paste),
            OsMenuItem::os_action("Select All", edit::SelectAll, OsAction::SelectAll),
        ]),
        Menu::new("View").items([OsMenuItem::action("Enter Full Screen", ToggleFullScreen)]),
        Menu::new("Window").items([
            OsMenuItem::action("Minimize", Minimize),
            OsMenuItem::action("Zoom", Zoom),
            OsMenuItem::separator(),
            OsMenuItem::action("Close Window", CloseWindow),
        ]),
        Menu::new("Help").items([]),
    ]
}

/// Installs the menu bar and its app-wide actions. The window's own items (minimize, zoom, full
/// screen, close) act on the window that has focus.
pub fn init_menus(cx: &mut App) {
    cx.bind_keys([
        KeyBinding::new("cmd-q", Quit, None),
        KeyBinding::new("cmd-h", Hide, None),
        KeyBinding::new("alt-cmd-h", HideOthers, None),
        KeyBinding::new("cmd-w", CloseWindow, None),
        KeyBinding::new("cmd-m", Minimize, None),
        KeyBinding::new("ctrl-cmd-f", ToggleFullScreen, None),
    ]);
    cx.on_action(|_: &Quit, cx| cx.quit());
    cx.on_action(|_: &Hide, cx| cx.hide());
    cx.on_action(|_: &HideOthers, cx| cx.hide_other_apps());
    cx.on_action(|_: &ShowAll, cx| cx.unhide_other_apps());
    cx.set_menus(app_menus());
}

/// The window items, handled on the window root.
pub fn window_actions<E: InteractiveElement>(el: E) -> E {
    el.on_action(|_: &Minimize, window, _| window.minimize_window())
        .on_action(|_: &Zoom, window, _| window.zoom_window())
        .on_action(|_: &ToggleFullScreen, window, _| window.toggle_fullscreen())
        .on_action(|_: &CloseWindow, window, _| window.remove_window())
}

#[allow(unused)]
fn _assert_gpui(_: gpui::Pixels) {}

/// Edit rights to Tasks in a workspace (a viewer sees the List's write controls disabled), and
/// none in a build the server holds read-only (`min_build`).
fn can_edit_tasks(ws: &crate::workspaces::Workspace, cx: &App) -> bool {
    let read_only = cx
        .try_global::<crate::tasks_frame::TasksConnection>()
        .is_some_and(|c| c.client.read_only());
    !read_only
        && matches!(
            ws.access(Module::Tasks),
            crate::workspaces::Access::Edit | crate::workspaces::Access::Admin
        )
}
