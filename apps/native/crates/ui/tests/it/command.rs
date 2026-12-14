//! NF-16 Command: a filtered list with groups, a ranking like cmdk's, keys on the input, and an
//! empty state; the caller can turn the built-in filter off.

use crate::overlay_support;

use moduo_ui::primitives::{command_score, Command, CommandEntry, CommandState};
use moduo_ui::rune::{self, Cx, El, Env, Key, Runtime};
use overlay_support::*;

const IDS: [&str; 4] = ["x9f3", "arch-7", "new-task", "tasks-today"];

#[derive(Default)]
struct App {
    cmd: CommandState,
    filter: bool,
    ran: Vec<String>,
}

fn entries() -> Vec<CommandEntry<App>> {
    let entry = |id: &'static str, label: &'static str, group: &'static str| {
        CommandEntry::new(id, label)
            .group(group)
            .on_run(move |s: &mut App| s.ran.push(id.to_string()))
    };
    vec![
        entry("x9f3", "Archive project", "Projects").keywords(["store"]),
        entry("arch-7", "Delete project", "Projects"),
        entry("new-task", "New task", "Tasks").shortcut("N"),
        entry("tasks-today", "Go to Today", "Tasks"),
    ]
}

fn view(s: &App, _: &mut Cx<App>) -> El {
    let list = Command::new("cmd", &s.cmd, |s: &mut App| &mut s.cmd)
        .entries(entries())
        .filter(s.filter)
        .build();
    rune::col().w_full().h_full().child(list)
}

fn mount(filter: bool) -> Runtime<App> {
    let app = App {
        filter,
        ..App::default()
    };
    let mut rt = Runtime::new(app, view, (1024.0, 700.0), Env::new(true, 2.0));
    settle(&mut rt);
    click(&mut rt, "cmd-input");
    rt
}

/// The ids of the items shown, top to bottom.
fn shown(rt: &Runtime<App>) -> Vec<&'static str> {
    let mut items: Vec<_> = IDS
        .into_iter()
        .filter_map(|id| live(rt, id).map(|e| (e.rect[1], id)))
        .collect();
    items.sort_by(|a, b| a.0.total_cmp(&b.0));
    items.into_iter().map(|(_, id)| id).collect()
}

#[test]
fn filters_on_keywords_not_ids() {
    let mut rt = mount(true);
    type_text(&mut rt, "store");
    assert_eq!(shown(&rt), ["x9f3"], "a keyword matches");
    for _ in 0..5 {
        key(&mut rt, Key::Backspace);
    }
    type_text(&mut rt, "arch");
    assert_eq!(
        shown(&rt),
        ["x9f3"],
        "the label matches; an id that happens to contain the letters does not"
    );
}

#[test]
fn ranks_a_prefix_above_a_scattered_match() {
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

    let mut rt = mount(true);
    type_text(&mut rt, "t");
    let order = shown(&rt);
    assert_eq!(
        order.first(),
        Some(&"tasks-today"),
        "the best match leads: {order:?}"
    );
}

#[test]
fn arrows_wrap_enter_runs_the_highlighted_item() {
    let mut rt = mount(true);
    assert!(
        highlighted(&rt, "x9f3"),
        "the first item starts highlighted"
    );
    key(&mut rt, Key::Up);
    assert!(
        highlighted(&rt, "tasks-today"),
        "Up from the first wraps to the last"
    );
    key(&mut rt, Key::Down);
    assert!(
        highlighted(&rt, "x9f3"),
        "Down from the last wraps to the first"
    );
    key(&mut rt, Key::Down);
    key(&mut rt, Key::Enter);
    assert_eq!(rt.state.ran, ["arch-7"], "Enter runs the highlighted item");
    assert!(
        focused(&rt, "cmd-input"),
        "the input keeps focus throughout"
    );
}

#[test]
fn an_empty_filter_shows_the_empty_state() {
    let mut rt = mount(true);
    type_text(&mut rt, "zzq");
    assert!(shown(&rt).is_empty());
    assert!(
        is_open(&rt, "cmd-empty"),
        "nothing matches: the empty state shows"
    );
}

#[test]
fn with_the_built_in_filter_off_the_callers_order_is_kept() {
    let mut rt = mount(false);
    type_text(&mut rt, "today");
    assert_eq!(
        shown(&rt),
        IDS,
        "the caller filters: every item stays, in its order"
    );
}

mod palette {
    use super::*;
    use moduo_ui::primitives::{root, Overlays};

    #[derive(Default)]
    struct Pal {
        open: bool,
        cmd: CommandState,
        ran: Vec<String>,
    }

    fn view(s: &Pal, cx: &mut Cx<Pal>) -> El {
        let mut ov = Overlays::new(cx);
        if s.open {
            Command::new("command", &s.cmd, |s: &mut Pal| &mut s.cmd)
                .entries(vec![CommandEntry::new("go", "Go to Today")
                    .on_run(|s: &mut Pal| s.ran.push("go".into()))])
                .dialog(&mut ov, |s: &mut Pal| s.open = false);
        }
        root(rune::col(), ov)
    }

    #[test]
    fn the_palette_focuses_its_input_and_closes_on_run_or_esc() {
        let mut rt = Runtime::new(Pal::default(), view, (1024.0, 700.0), Env::new(true, 2.0));
        rt.update(|s, _| s.open = true);
        settle(&mut rt);
        assert!(is_open(&rt, "command-dialog"));
        assert!(focused(&rt, "command-input"), "the input takes focus");
        key(&mut rt, Key::Escape);
        assert!(!is_open(&rt, "command-dialog"), "Esc closes it");
        rt.update(|s, _| s.open = true);
        settle(&mut rt);
        key(&mut rt, Key::Enter);
        assert_eq!(rt.state.ran, ["go"]);
        assert!(!is_open(&rt, "command-dialog"), "running an item closes it");
    }
}
