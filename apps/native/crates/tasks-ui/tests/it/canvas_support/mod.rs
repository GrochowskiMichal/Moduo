//! What the Board's and the Timeline's drawing tests share: a tiny window state holding a
//! `TasksUi`, mounted in a `rune::Runtime` with one view and its overlay layer, plus find, click
//! and drag helpers.

#![allow(dead_code)]

use moduo_tasks_ui::{TasksHost, TasksIntent, TasksUi};
use moduo_ui::primitives::{root, Overlays};
use moduo_ui::rune::runtime::ElementInfo;
use moduo_ui::rune::{Cx, El, Env, Runtime};

/// The window state: the Tasks slice and what its handlers asked the app to run.
pub struct Host {
    pub t: TasksUi,
    pub ran: Vec<TasksIntent>,
    pub draw: Draw,
}

impl TasksHost for Host {
    fn tasks(&mut self) -> &mut TasksUi {
        &mut self.t
    }

    fn run(&mut self, intents: Vec<TasksIntent>) {
        self.ran.extend(intents);
    }
}

/// The view under test: the Tasks state and the overlay layer in, its element out.
pub type Draw = fn(&TasksUi, &mut Overlays) -> El;

fn view(s: &Host, cx: &mut Cx<Host>) -> El {
    let mut ov = Overlays::new(cx);
    let body = (s.draw)(&s.t, &mut ov);
    root(body, ov)
}

/// `t` drawn by `draw` in a window of `size`, settled.
pub fn mount_view(t: TasksUi, draw: Draw, size: (f32, f32)) -> Runtime<Host> {
    let host = Host {
        t,
        ran: Vec::new(),
        draw,
    };
    let mut rt = Runtime::new(host, view, size, Env::new(true, 2.0));
    settle(&mut rt);
    rt
}

/// Runs frames until entrances, exits and layout reports settle.
pub fn settle<S: 'static>(rt: &mut Runtime<S>) {
    for _ in 0..30 {
        rt.frame(1.0 / 60.0);
    }
}

/// The live (mounted, not leaving) element keyed `key`.
pub fn live<S: 'static>(rt: &Runtime<S>, key: &str) -> Option<ElementInfo> {
    rt.elements()
        .into_iter()
        .find(|e| e.key.as_deref() == Some(key) && !e.exiting)
}

/// The live element keyed `key`, or a failure naming it.
pub fn get<S: 'static>(rt: &Runtime<S>, key: &str) -> ElementInfo {
    live(rt, key).unwrap_or_else(|| panic!("no live element {key}"))
}

pub fn label<S: 'static>(rt: &Runtime<S>, key: &str) -> Option<String> {
    live(rt, key).and_then(|e| e.label)
}

/// `[x, y, w, h]` as laid out.
pub fn rect<S: 'static>(rt: &Runtime<S>, key: &str) -> [f32; 4] {
    get(rt, key).rect
}

pub fn center<S: 'static>(rt: &Runtime<S>, key: &str) -> (f32, f32) {
    let r = rect(rt, key);
    (r[0] + r[2] / 2.0, r[1] + r[3] / 2.0)
}

/// Live elements whose key starts with `prefix`.
pub fn count<S: 'static>(rt: &Runtime<S>, prefix: &str) -> usize {
    rt.elements()
        .iter()
        .filter(|e| !e.exiting && e.key.as_deref().is_some_and(|k| k.starts_with(prefix)))
        .count()
}

/// A left click at the middle of `key`, then settles.
pub fn click_on<S: 'static>(rt: &mut Runtime<S>, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("no {key} to click"));
    tap(rt, (x, y));
}

/// A left click at `at`, then settles.
pub fn tap<S: 'static>(rt: &mut Runtime<S>, at: (f32, f32)) {
    rt.pointer_move(at.0, at.1);
    rt.frame(1.0 / 60.0);
    rt.pointer_down(at.0, at.1);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(at.0, at.1);
    settle(rt);
}

/// A press at `from` moved in steps to `to`, held there (not released).
pub fn drag_to<S: 'static>(rt: &mut Runtime<S>, from: (f32, f32), to: (f32, f32)) {
    rt.pointer_move(from.0, from.1);
    rt.frame(1.0 / 60.0);
    rt.pointer_down(from.0, from.1);
    rt.frame(1.0 / 60.0);
    for i in 1..=8 {
        let f = i as f32 / 8.0;
        rt.pointer_move(from.0 + (to.0 - from.0) * f, from.1 + (to.1 - from.1) * f);
        rt.frame(1.0 / 60.0);
    }
    settle(rt);
}

/// Lets go at `at`, then settles.
pub fn release<S: 'static>(rt: &mut Runtime<S>, at: (f32, f32)) {
    rt.pointer_move(at.0, at.1);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(at.0, at.1);
    settle(rt);
}

/// What the views asked the app to run since the last call.
pub fn ran(rt: &mut Runtime<Host>) -> Vec<TasksIntent> {
    std::mem::take(&mut rt.state.ran)
}

/// A token's px in the default appearance.
pub fn token_px(t: moduo_ui::Token) -> f32 {
    moduo_ui::theme::px(t)
}
