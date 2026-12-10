//! `Overlays::region`: a surface builds again only when a `Tracked` value it read changes, the
//! floating surfaces it pushed come back when it is reused, and in a debug build a region that
//! reads plain state fails the test that shows it.

use moduo_ui::primitives::{root, Overlays};
use moduo_ui::rune::{self, Cx, El, Env, Runtime, Tracked};

#[derive(Default)]
struct App {
    title: Tracked<String>,
    count: Tracked<u32>,
    menu: Tracked<bool>,
    /// Read by the stale view only: a region must never read plain state.
    plain: String,
    builds: std::cell::Cell<u32>,
}

fn view(s: &App, cx: &mut Cx<App>) -> El {
    let mut ov = Overlays::new(cx);
    let a = ov.region("pane-a", |ov| {
        s.builds.set(s.builds.get() + 1);
        if *s.menu {
            ov.push(rune::el().key("pane-a-float"));
        }
        rune::col().child(rune::text(s.title.as_str()).key("pane-a-text"))
    });
    let b = ov.region("pane-b", |_| {
        rune::col().child(rune::text(s.count.to_string()).key("pane-b-text"))
    });
    root(rune::col().child(a).child(b), ov)
}

fn stale_view(s: &App, cx: &mut Cx<App>) -> El {
    let mut ov = Overlays::new(cx);
    let a = ov.region("pane-a", |_| {
        rune::text(s.plain.as_str()).key("pane-a-text")
    });
    let b = ov.region("pane-b", |_| {
        rune::col().child(rune::text(s.count.to_string()).key("pane-b-text"))
    });
    root(rune::col().child(a).child(b), ov)
}

fn settle<S: 'static>(rt: &mut Runtime<S>) {
    for _ in 0..4 {
        rt.frame(1.0 / 60.0);
    }
}

fn shown<S: 'static>(rt: &Runtime<S>, key: &str) -> Option<String> {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key) && !e.exiting)
        .map(|e| e.text.unwrap_or_default())
}

#[test]
fn a_region_builds_again_only_for_what_it_read() {
    let app = App {
        title: Tracked::new("Inbox".into()),
        ..App::default()
    };
    let mut rt = Runtime::new(app, view, (400.0, 300.0), Env::new(true, 2.0));
    settle(&mut rt);
    let built = rt.state.builds.get();
    rt.update(|s, _| *s.count = 3);
    settle(&mut rt);
    assert_eq!(shown(&rt, "pane-b-text").as_deref(), Some("3"));
    // Debug builds build a reused region once more to check it; release builds don't at all.
    let checks = u32::from(cfg!(debug_assertions));
    assert_eq!(
        rt.state.builds.get(),
        built + checks,
        "pane A read nothing that changed"
    );
    rt.update(|s, _| *s.title = "All".into());
    settle(&mut rt);
    assert_eq!(shown(&rt, "pane-a-text").as_deref(), Some("All"));
}

#[test]
fn a_reused_region_keeps_its_floating_surfaces() {
    let mut rt = Runtime::new(App::default(), view, (400.0, 300.0), Env::new(true, 2.0));
    rt.update(|s, _| *s.menu = true);
    settle(&mut rt);
    assert!(shown(&rt, "pane-a-float").is_some());
    rt.update(|s, _| *s.count = 1);
    settle(&mut rt);
    assert!(
        shown(&rt, "pane-a-float").is_some(),
        "replayed while pane A is reused"
    );
    rt.update(|s, _| *s.menu = false);
    settle(&mut rt);
    assert!(shown(&rt, "pane-a-float").is_none());
}

#[cfg(debug_assertions)]
#[test]
#[should_panic(expected = "isn't Tracked")]
fn a_region_reading_plain_state_fails() {
    let app = App {
        plain: "before".into(),
        ..App::default()
    };
    let mut rt = Runtime::new(app, stale_view, (400.0, 300.0), Env::new(true, 2.0));
    settle(&mut rt);
    rt.update(|s, _| {
        s.plain = "after".into();
        *s.count = 1;
    });
    settle(&mut rt);
}
