//! NF-29 (AC10, AC11): the signed-in window's top bar. Tabs come from the one module table,
//! filtered by permission; ⌘N selects the n-th; the
//! switcher (⌘⇧W) lists workspaces and switches; the right cluster keeps its place at the
//! smallest window; the avatar menu logs out without a fetch.

mod support;

use moduo_app::chrome::workspace_label;
use moduo_app::tasks_open::OpenEntity;
use moduo_app::workspaces::Access;
use support::*;

#[test]
fn every_module_tab_shows_and_cmd_3_selects_tasks() {
    let mut rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 840.0));
    assert_eq!(label(&rt, "module-tab-tasks").as_deref(), Some("Tasks"));
    for other in ["home", "notes", "calendar", "email", "contacts", "chat"] {
        assert!(
            shown(&rt, &format!("module-tab-{other}")),
            "{other} shows its tab"
        );
    }
    rt.state
        .signed
        .as_mut()
        .unwrap()
        .gate
        .chrome_mut()
        .unwrap()
        .active = None;
    step(&mut rt);
    chord(&mut rt, '3', false);
    assert_eq!(rt.state.chrome_ref().unwrap().active, Some("tasks"));
    assert!(shown(&rt, "panel-center"), "the Tasks frame is open");
    assert!(shown(&rt, "tasks-center"));
}

#[test]
fn a_module_with_permission_none_has_no_tab() {
    let rt = signed_in(vec![ws("w1", "Alpha", Access::None)], (1280.0, 840.0));
    assert!(!shown(&rt, "module-tab-tasks"));
    // Home and Email follow no permission: Home opens, as its placeholder.
    assert!(shown(&rt, "module-tab-home"));
    assert!(shown(&rt, "module-placeholder"));
    assert_eq!(rt.state.chrome_ref().unwrap().active, Some("home"));
    assert!(
        rt.state.chrome_ref().unwrap().tasks.is_none(),
        "no Tasks slot opens"
    );
}

#[test]
fn the_switcher_lists_workspaces_and_switches() {
    let mut rt = signed_in(
        vec![
            ws("w1", "Alpha workspace", Access::Edit),
            ws("w2", "Beta", Access::None),
        ],
        (1280.0, 840.0),
    );
    assert_eq!(label(&rt, "workspace-switcher").as_deref(), Some("Alpha"));
    chord(&mut rt, 'w', true);
    for _ in 0..10 {
        step(&mut rt);
    }
    assert!(shown(&rt, "workspace-w1"));
    assert!(shown(&rt, "workspace-w2"));
    click(&mut rt, "workspace-w2");
    for _ in 0..10 {
        step(&mut rt);
    }
    let chrome = rt.state.chrome_ref().unwrap();
    assert_eq!(chrome.workspace().id, "w2");
    assert!(chrome.tasks.is_none(), "no Tasks in Beta: its slot goes");
    assert_eq!(label(&rt, "workspace-switcher").as_deref(), Some("Beta"));
    assert!(!shown(&rt, "module-tab-tasks"));
    assert!(shown(&rt, "module-placeholder"));
}

#[test]
fn workspace_names_drop_the_word_workspace() {
    assert_eq!(workspace_label("Acme workspace"), "Acme");
    assert_eq!(workspace_label(" Workspace "), "Workspace");
    assert_eq!(workspace_label("Studio"), "Studio");
}

#[test]
fn the_right_cluster_stays_in_the_smallest_window() {
    let rt = signed_in(
        vec![ws(
            "w1",
            "An extremely long workspace name that would push everything else aside",
            Access::Edit,
        )],
        (1024.0, 700.0),
    );
    let (help, bell, avatar) = (
        rect(&rt, "help-menu"),
        rect(&rt, "notifications"),
        rect(&rt, "avatar-menu"),
    );
    assert!(
        help[0] + help[2] <= bell[0] && bell[0] + bell[2] <= avatar[0],
        "help, bell, avatar"
    );
    assert!(
        avatar[0] + avatar[2] <= 1024.0,
        "and it stays in the window"
    );
    let tab = rect(&rt, "module-tab-tasks");
    let switcher = rect(&rt, "workspace-switcher");
    assert!(
        switcher[0] + switcher[2] <= tab[0],
        "the name truncates before the tabs"
    );
}

#[test]
fn the_avatar_menu_logs_out_without_a_fetch() {
    let mut rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 840.0));
    click(&mut rt, "avatar-menu");
    for _ in 0..5 {
        step(&mut rt);
    }
    assert!(shown(&rt, "log-out"));
    click(&mut rt, "log-out");
    for _ in 0..5 {
        step(&mut rt);
    }
    assert!(rt.state.signed.is_none(), "back to sign-in at once");
    assert!(shown(&rt, "signin-email"));
}

#[test]
fn the_bell_opens_an_empty_panel() {
    let mut rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 840.0));
    click(&mut rt, "notifications");
    for _ in 0..5 {
        step(&mut rt);
    }
    assert_eq!(
        label(&rt, "notifications-empty").as_deref(),
        Some("You’re all caught up")
    );
}

#[test]
fn a_tab_press_notes_an_on_purpose_open_a_link_never_does() {
    // AO-10: only the tab or its ⌘ number may open a module's first-visit modal.
    let mut rt = signed_in(vec![ws("w1", "Alpha", Access::Edit)], (1280.0, 840.0));
    let intent = |rt: &Rt| rt.state.chrome_ref().unwrap().visit_intent;
    let by_link = |rt: &Rt| {
        rt.state
            .chrome_ref()
            .unwrap()
            .tasks
            .as_ref()
            .unwrap()
            .arrived_by_link
    };
    assert_eq!(
        intent(&rt),
        None,
        "the window opening on Tasks notes nothing"
    );
    click(&mut rt, "module-tab-notes");
    assert_eq!(
        intent(&rt),
        None,
        "a module with no first visit here spends it"
    );
    click(&mut rt, "module-tab-tasks");
    assert_eq!(
        intent(&rt),
        Some("tasks"),
        "waits for the person's prefs and Tasks' server read"
    );
    assert!(
        !rt.state
            .chrome_ref()
            .unwrap()
            .tasks
            .as_ref()
            .unwrap()
            .ui
            .dialogs
            .welcome
            .open
    );

    // A link holds the place; the tab pressed on the open Tasks keeps it held.
    moduo_app::tasks_host::open_entity(&mut rt.state, OpenEntity::task("t1"));
    step(&mut rt);
    assert!(by_link(&rt));
    click(&mut rt, "module-tab-tasks");
    assert!(by_link(&rt), "Tasks was already open on the link");
    // Away and back by the tab: opened on purpose, no longer on the link.
    click(&mut rt, "module-tab-notes");
    click(&mut rt, "module-tab-tasks");
    assert!(!by_link(&rt));
}
