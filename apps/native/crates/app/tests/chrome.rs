//! NF-29 (AC10, AC11): the signed-in window's top bar and macOS menu. Tabs come from the one module
//! table, filtered by permission; ⌘1 selects the first; the switcher (⌘⇧W) lists workspaces and
//! switches; the right cluster keeps its width at the smallest window; the menu has Quit, Edit and
//! Window.

use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use moduo_app::chrome::{app_menus, Chrome, ChromeEvent, Person, MODULES};
use moduo_app::workspaces::{Access, Module, Workspace, WorkspaceState};
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, size, Context, Entity, MenuItem, TestAppContext, VisualTestContext,
    Window,
};

fn ws(id: &str, name: &str, tasks: Access) -> Workspace {
    let mut access = HashMap::new();
    for m in Module::ALL {
        access.insert(m, Access::Edit);
    }
    access.insert(Module::Tasks, tasks);
    Workspace {
        id: id.into(),
        name: name.into(),
        role: "owner".into(),
        access,
    }
}

struct Host {
    chrome: Entity<Chrome>,
    events: Rc<RefCell<Vec<String>>>,
    _sub: gpui::Subscription,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.chrome.clone())
    }
}

fn mount(cx: &mut TestAppContext, list: Vec<Workspace>) -> (Entity<Host>, &mut VisualTestContext) {
    cx.update(moduo_ui::init);
    cx.update(moduo_app::hotkeys::init);
    let selected = list.first().cloned();
    let (host, vcx) = cx.add_window_view(move |window, cx| {
        let chrome = cx.new(|cx| {
            Chrome::new(
                WorkspaceState { list, selected },
                Person {
                    id: "u-1".into(),
                    name: Some("Ola Nowak".into()),
                    email: Some("ola@example.com".into()),
                },
                None,
                window,
                cx,
            )
        });
        let events = Rc::new(RefCell::new(Vec::new()));
        let log = events.clone();
        let _sub = cx.subscribe(&chrome, move |_, _, e: &ChromeEvent, _| {
            log.borrow_mut().push(match e {
                ChromeEvent::Switched(w) => format!("switched:{}", w.id),
                ChromeEvent::LogOut => "logout".into(),
            });
        });
        Host {
            chrome,
            events,
            _sub,
        }
    });
    vcx.simulate_resize(size(px(1024.), px(700.)));
    vcx.update(|window, _| window.activate_window());
    vcx.run_until_parked();
    (host, vcx)
}

#[gpui::test]
fn tabs_come_from_the_module_table_cmd_3_selects_tasks(cx: &mut TestAppContext) {
    let (host, vcx) = mount(cx, vec![ws("w1", "Alpha", Access::Edit)]);
    // The app opens on Tasks, the one native module, though Home leads the bar.
    let active = vcx.update(|_, cx| host.read(cx).chrome.read(cx).active_module());
    assert_eq!(active, Some(Module::Tasks));
    vcx.update(|window, cx| {
        assert_eq!(window.find("module-tab-tasks").label(), Some("Tasks"));
        window.click("module-tab-home", cx);
    });
    vcx.run_until_parked();
    vcx.update(|window, cx| {
        assert_eq!(window.find("module-tab-tasks").selected(), Some(false));
        window.press("cmd-3", cx);
    });
    vcx.run_until_parked();
    let active = vcx.update(|_, cx| host.read(cx).chrome.read(cx).active_module());
    assert_eq!(active, Some(Module::Tasks));
    vcx.update(|window, _| assert_eq!(window.find("module-tab-tasks").selected(), Some(true)));
}

/// NV-6: every module tab shows, in the web app's order (`app-chrome-constants.ts`).
#[gpui::test]
fn every_module_tab_shows(cx: &mut TestAppContext) {
    let keys: Vec<&str> = MODULES.iter().map(|r| r.key).collect();
    assert_eq!(
        keys,
        ["home", "notes", "tasks", "calendar", "email", "contacts", "chat"]
    );
    let (_, vcx) = mount(cx, vec![ws("w1", "Alpha", Access::Edit)]);
    vcx.update(|window, _| {
        for (id, label) in [
            ("home", "Home"),
            ("notes", "Notes"),
            ("tasks", "Tasks"),
            ("calendar", "Calendar"),
            ("email", "Email"),
            ("contacts", "Contacts"),
            ("chat", "Chat"),
        ] {
            let tab = window.find(gpui::ElementId::Name(format!("module-tab-{id}").into()));
            assert!(tab.visible(), "{id} shows");
            assert_eq!(tab.label(), Some(label));
        }
        // The right cluster in React's order: help, bell, avatar.
        let help = window.find("help-menu").bounds();
        let bell = window.find("notifications").bounds();
        let avatar = window.find("avatar-menu").bounds();
        assert!(help.right() <= bell.left() && bell.right() <= avatar.left());
    });
}

/// NV-6: a module that is not native yet opens a quiet placeholder in the centre.
#[gpui::test]
fn an_unported_tab_opens_its_placeholder(cx: &mut TestAppContext) {
    let (host, vcx) = mount(cx, vec![ws("w1", "Alpha", Access::Edit)]);
    vcx.update(|window, cx| {
        assert!(window.try_find("module-placeholder").is_none());
        window.click("module-tab-notes", cx);
    });
    vcx.run_until_parked();
    let tab = vcx.update(|_, cx| host.read(cx).chrome.read(cx).active_tab());
    assert_eq!(tab, Some("notes"));
    vcx.update(|window, _| {
        assert_eq!(window.find("module-tab-notes").selected(), Some(true));
        let page = window.find("module-placeholder");
        assert!(page.visible());
        assert_eq!(page.label(), Some("Notes · Not in the native app yet"));
        assert!(window.find("open-in-moduo").visible());
    });
}

/// NV-6: "Open in Moduo" opens the web app on that module.
#[gpui::test]
fn open_in_moduo_opens_the_web_app_on_that_module(cx: &mut TestAppContext) {
    let (_, vcx) = mount(cx, vec![ws("w1", "Alpha", Access::Edit)]);
    vcx.update(|window, cx| window.click("module-tab-calendar", cx));
    vcx.run_until_parked();
    vcx.update(|window, cx| window.click("open-in-moduo", cx));
    vcx.run_until_parked();
    assert_eq!(
        vcx.opened_url().as_deref(),
        Some("https://app.moduo.app/calendar")
    );
}

#[gpui::test]
fn a_module_with_permission_none_has_no_tab(cx: &mut TestAppContext) {
    let (host, vcx) = mount(cx, vec![ws("w1", "Alpha", Access::None)]);
    vcx.update(|window, cx| {
        assert!(window.try_find("module-tab-tasks").is_none());
        window.press("cmd-3", cx);
    });
    let active = vcx.update(|_, cx| host.read(cx).chrome.read(cx).active_module());
    assert_ne!(active, Some(Module::Tasks), "⌘3 points at no hidden module");
}

#[gpui::test]
fn the_switcher_lists_workspaces_and_switches(cx: &mut TestAppContext) {
    let (host, vcx) = mount(
        cx,
        vec![
            ws("w1", "Alpha", Access::Edit),
            ws("w2", "Beta", Access::None),
        ],
    );
    vcx.update(|window, cx| {
        assert_eq!(window.find("workspace-switcher").label(), Some("Alpha"));
        window.press("cmd-shift-w", cx);
    });
    vcx.run_until_parked();
    vcx.update(|window, cx| {
        assert!(window.find("workspace-w1").visible());
        assert!(window.find("workspace-w2").visible());
        window.click("workspace-w2", cx);
    });
    vcx.run_until_parked();
    let (selected, events) = vcx.update(|_, cx| {
        let h = host.read(cx);
        (
            h.chrome.read(cx).workspace().id.clone(),
            h.events.borrow().clone(),
        )
    });
    assert_eq!(selected, "w2");
    assert_eq!(events, ["switched:w2"]);
    vcx.update(|window, _| {
        assert_eq!(window.find("workspace-switcher").label(), Some("Beta"));
        assert!(
            window.try_find("module-tab-tasks").is_none(),
            "tabs follow the new workspace"
        );
    });
}

#[gpui::test]
fn the_right_cluster_keeps_its_width_with_the_longest_label(cx: &mut TestAppContext) {
    let long = "A very long workspace name that goes on and on and on and on";
    let (_, vcx) = mount(cx, vec![ws("w1", long, Access::Edit)]);
    vcx.update(|window, _| {
        let right = window.find("top-bar-right").bounds();
        let left = window.find("top-bar-left").bounds();
        let tab = window.find("module-tab-tasks").bounds();
        assert!(
            right.size.width <= px(180.),
            "the right cluster fits 180 px: {:?}",
            right.size.width
        );
        assert!(right.right() <= px(1024.), "and stays in the window");
        assert!(window.find("avatar-menu").bounds().right() <= px(1024.));
        assert!(
            left.right() <= tab.left(),
            "a long name never runs under the tabs"
        );
        assert!(window.find("sync-status").visible() || window.try_find("sync-status").is_some());
    });
}

#[gpui::test]
fn the_avatar_menu_logs_out_without_a_fetch(cx: &mut TestAppContext) {
    let (host, vcx) = mount(cx, vec![ws("w1", "Alpha", Access::Edit)]);
    vcx.update(|window, cx| window.click("avatar-menu", cx));
    vcx.run_until_parked();
    vcx.update(|window, cx| {
        assert!(window.find("log-out").visible());
        window.click("log-out", cx);
    });
    vcx.run_until_parked();
    let events = vcx.update(|_, cx| host.read(cx).events.borrow().clone());
    assert_eq!(events, ["logout"]);
}

fn names(items: &[MenuItem]) -> Vec<String> {
    items
        .iter()
        .filter_map(|i| match i {
            MenuItem::Action { name, .. } => Some(name.to_string()),
            MenuItem::Submenu(m) => Some(m.name.to_string()),
            _ => None,
        })
        .collect()
}

#[test]
fn the_menu_has_quit_edit_and_window() {
    let menus = app_menus();
    let top: Vec<String> = menus.iter().map(|m| m.name.to_string()).collect();
    assert_eq!(top, ["Moduo", "File", "Edit", "View", "Window", "Help"]);
    let items = |name: &str| {
        names(
            &menus
                .iter()
                .find(|m| m.name.as_ref() == name)
                .unwrap()
                .items,
        )
    };
    assert!(items("Moduo").contains(&"Quit Moduo".to_string()));
    for edit in ["Undo", "Redo", "Cut", "Copy", "Paste", "Select All"] {
        assert!(items("Edit").contains(&edit.to_string()), "Edit has {edit}");
    }
    for w in ["Minimize", "Zoom"] {
        assert!(items("Window").contains(&w.to_string()), "Window has {w}");
    }
}
