//! NF-16 Command: a filtered list with groups, a ranking like cmdk's, keys on the input, and an
//! empty state; the caller can turn the built-in filter off.

use std::cell::RefCell;
use std::rc::Rc;

use gpui_kit::test::TestWindowExt as _;
use gpui_kit::AnyWindowHandle;
use moduo_ui::gpui::{self, div, prelude::*, Context, Entity, TestAppContext, Window};
use moduo_ui::primitives::{command_score, Command, CommandEntry};

struct Harness {
    command: Entity<Command>,
}

impl Render for Harness {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(self.command.clone())
    }
}

fn entries(ran: &Rc<RefCell<Vec<String>>>) -> Vec<CommandEntry> {
    let entry = |id: &'static str, label: &'static str, group: &'static str| {
        let ran = ran.clone();
        CommandEntry::new(id, label)
            .group(group)
            .on_run(move |_, _| ran.borrow_mut().push(id.to_string()))
    };
    vec![
        entry("x9f3", "Archive project", "Projects").keywords(["store"]),
        entry("arch-7", "Delete project", "Projects"),
        entry("new-task", "New task", "Tasks").shortcut("N"),
        entry("tasks-today", "Go to Today", "Tasks"),
    ]
}

fn mount(cx: &mut TestAppContext, filter: bool) -> (AnyWindowHandle, Rc<RefCell<Vec<String>>>) {
    cx.update(moduo_ui::init);
    let ran = Rc::new(RefCell::new(Vec::new()));
    let list = entries(&ran);
    let window = cx.add_window(move |window, cx| {
        let command = cx.new(|cx| Command::new("cmd", window, cx).entries(list).filter(filter));
        Harness { command }
    });
    window
        .update(cx, |_, window, _| window.activate_window())
        .unwrap();
    cx.run_until_parked();
    let h: AnyWindowHandle = window.into();
    act(cx, h, |w, cx| w.click("cmd-input", cx));
    (h, ran)
}

fn act(cx: &mut TestAppContext, h: AnyWindowHandle, f: impl FnOnce(&mut Window, &mut gpui::App)) {
    cx.update_window(h, |_, window, cx| f(window, cx)).unwrap();
    cx.run_until_parked();
}

fn type_text(cx: &mut TestAppContext, h: AnyWindowHandle, text: &'static str) {
    for ch in text.chars() {
        let s: &'static str = Box::leak(ch.to_string().into_boxed_str());
        act(cx, h, move |w, cx| w.input(s, cx));
    }
}

/// The ids of the items shown, top to bottom.
fn shown(cx: &mut TestAppContext, h: AnyWindowHandle) -> Vec<&'static str> {
    cx.update_window(h, |_, window, cx| {
        window.render_frame(cx);
        let mut items: Vec<_> = ["x9f3", "arch-7", "new-task", "tasks-today"]
            .into_iter()
            .filter_map(|id| {
                window
                    .try_find(id)
                    .filter(|s| s.visible())
                    .map(|s| (s.bounds().top(), id))
            })
            .collect();
        items.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap());
        items.into_iter().map(|(_, id)| id).collect()
    })
    .unwrap()
}

fn lit(cx: &mut TestAppContext, h: AnyWindowHandle, id: &'static str) -> bool {
    cx.update_window(h, move |_, window, cx| {
        window.render_frame(cx);
        window.find(id).selected() == Some(true)
    })
    .unwrap()
}

#[gpui::test]
fn filters_on_keywords_not_ids(cx: &mut TestAppContext) {
    let (h, _) = mount(cx, true);
    type_text(cx, h, "store");
    assert_eq!(shown(cx, h), ["x9f3"], "a keyword matches");
    act(cx, h, |w, cx| {
        for _ in 0..5 {
            w.press("backspace", cx);
        }
    });
    type_text(cx, h, "arch");
    assert_eq!(
        shown(cx, h),
        ["x9f3"],
        "the label matches; an id that happens to contain the letters does not"
    );
}

#[gpui::test]
fn ranks_a_prefix_above_a_scattered_match(cx: &mut TestAppContext) {
    // Table first: the score's order, as cmdk's command-score orders them.
    let s = |label: &str, q: &str| command_score(label, &[], q);
    assert!(
        s("New task", "new") > s("Renew it", "new"),
        "a prefix beats a later run"
    );
    assert!(
        s("Go to Today", "tod") > s("Tasks overdue", "tod"),
        "a word start beats scattered letters"
    );
    assert!(
        s("Tasks overdue", "tod") > 0.0,
        "scattered letters in order still match"
    );
    assert_eq!(s("New task", "xyz"), 0.0, "missing letters do not match");
    assert_eq!(
        s("Archive", "ARCH"),
        s("Archive", "arch"),
        "case does not matter"
    );

    let (h, _) = mount(cx, true);
    type_text(cx, h, "t");
    let order = shown(cx, h);
    assert_eq!(
        order.first(),
        Some(&"tasks-today"),
        "the best match leads: {order:?}"
    );
}

#[gpui::test]
fn arrows_wrap_enter_runs_the_highlighted_item(cx: &mut TestAppContext) {
    let (h, ran) = mount(cx, true);
    assert!(lit(cx, h, "x9f3"), "the first item starts highlighted");
    act(cx, h, |w, cx| w.press("up", cx));
    assert!(
        lit(cx, h, "tasks-today"),
        "Up from the first wraps to the last"
    );
    act(cx, h, |w, cx| w.press("down", cx));
    assert!(lit(cx, h, "x9f3"), "Down from the last wraps to the first");
    act(cx, h, |w, cx| w.press("down", cx));
    act(cx, h, |w, cx| w.press("enter", cx));
    assert_eq!(*ran.borrow(), ["arch-7"], "Enter runs the highlighted item");
    let input_focused = cx
        .update_window(h, |_, window, cx| {
            window.render_frame(cx);
            window.find("cmd-input").focused()
        })
        .unwrap();
    assert_eq!(
        input_focused,
        Some(true),
        "the input keeps focus throughout"
    );
}

#[gpui::test]
fn an_empty_filter_shows_the_empty_state(cx: &mut TestAppContext) {
    let (h, _) = mount(cx, true);
    type_text(cx, h, "zzq");
    assert!(shown(cx, h).is_empty());
    let empty = cx
        .update_window(h, |_, window, cx| {
            window.render_frame(cx);
            window.try_find("cmd-empty").is_some_and(|s| s.visible())
        })
        .unwrap();
    assert!(empty, "nothing matches: the empty state shows");
}

#[gpui::test]
fn with_the_built_in_filter_off_the_callers_order_is_kept(cx: &mut TestAppContext) {
    let (h, _) = mount(cx, false);
    type_text(cx, h, "today");
    assert_eq!(
        shown(cx, h),
        ["x9f3", "arch-7", "new-task", "tasks-today"],
        "the caller filters: every item stays, in its order"
    );
}
