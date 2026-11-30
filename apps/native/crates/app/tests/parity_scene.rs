//! NV-3 (AC1, AC2 their native part): `MODUO_SCENE` plays a scene from `e2e/parity/scenes.json`
//! with the app's own actions, the frozen clock (`MODUO_NOW`, `MODUO_TZ`) reaches every view, and
//! `MODUO_SNAPSHOT` writes `<dir>/<scene>.png` only once the store and the frame have settled.
//!
//! The traps: a scene played before the sync filled the device copy captures a half-empty window
//! (the store's settled flag decides, never a sleep); a view built on the wall clock drifts.

use std::cell::RefCell;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::sync::Arc;

use moduo_app::parity::{self, Capture, Scene, Tick};
use moduo_app::tasks_frame::{CenterPane, RailPane, TasksFrame};
use moduo_app::workspaces::TaskKey;
use moduo_contracts::model::{Bucket, Task};
use moduo_contracts::vocab::TaskStatus;
use moduo_tasks_core::display::TaskLayout;
use moduo_tasks_store::store::Snapshot;
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{
    self, div, prelude::*, px, AnyWindowHandle, App, Context, Entity, TestAppContext, Window,
};
use moduo_ui::Root;

// ── Fixtures ─────────────────────────────────────────────────────────────────

fn folder(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("moduo-nv3-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn bucket(id: &str, name: &str, system: bool) -> Bucket {
    Bucket {
        id: id.into(),
        workspace_id: "w1".into(),
        owner_id: "u1".into(),
        name: name.into(),
        is_system: system,
        group: None,
        position: id.into(),
        status: None,
        starts_on: None,
        target_on: None,
        lead_id: None,
        client_contact_id: None,
        client_company_id: None,
        area_id: None,
        created_at: "2026-10-01T00:00:00Z".into(),
        updated_at: "2026-10-01T00:00:00Z".into(),
        deleted_at: None,
        color: None,
        archived_at: None,
        description: None,
    }
}

fn task(id: &str, number: i64, project: &str, title: &str, position: &str) -> Task {
    Task {
        id: id.into(),
        workspace_id: "w1".into(),
        bucket_id: project.into(),
        title: title.into(),
        position: position.into(),
        number: Some(number),
        creator_id: "u1".into(),
        assignee_id: Some("u1".into()),
        status: TaskStatus::Todo,
        ..Task::default()
    }
}

/// The parity names in small: Website (PAR-1, PAR-2), Mobile app (PAR-3). `synced` is the store's
/// word: the server answered and the rest is read; otherwise only the device copy is showing.
fn snap(synced: bool) -> Arc<Snapshot> {
    let mut doing = task("t2", 2, "p1", "Ship the hero", "b");
    doing.status = TaskStatus::InProgress;
    Arc::new(Snapshot {
        user_id: "u1".into(),
        workspace_id: "w1".into(),
        loaded: true,
        from_cache: !synced,
        rest_loaded: synced,
        tasks: Arc::new(vec![
            task("t1", 1, "p1", "Write the brief", "a"),
            doing,
            task("t3", 3, "p2", "Book the venue", "c"),
        ]),
        buckets: Arc::new(vec![
            bucket("inbox-1", "Inbox", true),
            bucket("p1", "Website", false),
            bucket("p2", "Mobile app", false),
        ]),
        ..Snapshot::default()
    })
}

fn scene(id: &str) -> Scene {
    let file = parity::load_scenes(&parity::scenes_path()).expect("e2e/parity/scenes.json reads");
    file.scenes
        .into_iter()
        .find(|s| s.id == id)
        .unwrap_or_else(|| panic!("no scene {id}"))
}

/// A scene of our own, in the shared step vocabulary.
fn scene_of(id: &str, steps: serde_json::Value) -> Scene {
    serde_json::from_value(serde_json::json!({
        "id": id,
        "look": "default",
        "native": { "steps": steps },
    }))
    .expect("a scene reads from the shared step vocabulary")
}

// ── The app's rail and centre in a window ────────────────────────────────────

struct Host {
    frame: Entity<TasksFrame>,
    rail: Entity<RailPane>,
    center: Entity<CenterPane>,
}

impl Render for Host {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .w(px(1280.))
            .h(px(840.))
            .flex()
            .child(div().w(px(280.)).h_full().child(self.rail.clone()))
            .child(div().w(px(1000.)).h_full().child(self.center.clone()))
    }
}

fn mount(
    cx: &mut TestAppContext,
    name: &str,
    synced: bool,
) -> (AnyWindowHandle, Entity<TasksFrame>) {
    cx.update(moduo_ui::init);
    cx.update(moduo_app::hotkeys::init);
    let dir = folder(name);
    let slot: Rc<RefCell<Option<Entity<Host>>>> = Rc::default();
    let s = slot.clone();
    let window = cx.add_window(move |window, cx| {
        let frame = cx.new(|cx| TasksFrame::new_in("u1", "w1", Some(dir), cx));
        let (f1, f2) = (frame.clone(), frame.clone());
        let host = cx.new(|cx| Host {
            frame,
            rail: cx.new(|cx| RailPane::new(f1, cx)),
            center: cx.new(|cx| CenterPane::new(f2, cx)),
        });
        *s.borrow_mut() = Some(host.clone());
        Root::new(host, window, cx)
    });
    let host = slot.borrow().clone().unwrap();
    let frame = cx.update(|cx| host.read(cx).frame.clone());
    let h: AnyWindowHandle = window.into();
    cx.update_window(h, |_, w, _| w.activate_window()).unwrap();
    frame.update(cx, |f, cx| {
        f.opener_mut().set_task_key(
            "w1",
            TaskKey {
                key: Some("PAR".into()),
                aliases: Vec::new(),
            },
        );
        f.set_snapshot(snap(synced), cx);
    });
    cx.run_until_parked();
    (h, frame)
}

/// What the writer was handed: the paths, in order.
type Wrote = Rc<RefCell<Vec<PathBuf>>>;

fn capture(scene: Scene, dir: &Path) -> (Capture, Wrote) {
    let wrote: Wrote = Rc::default();
    let w = wrote.clone();
    let writer = Box::new(move |_: &Window, path: &Path| {
        std::fs::write(path, b"png").map_err(|e| e.to_string())?;
        w.borrow_mut().push(path.to_path_buf());
        Ok(())
    });
    (Capture::new(scene, dir.to_path_buf(), writer, None), wrote)
}

/// One frame: the capture looks, then the window draws (the app ticks once per drawn frame).
fn tick(
    cx: &mut TestAppContext,
    h: AnyWindowHandle,
    frame: &Entity<TasksFrame>,
    c: &mut Capture,
) -> Tick {
    let frame = frame.clone();
    let t = cx
        .update_window(h, |_, w, cx| {
            let t = c.tick(&frame, w, cx);
            w.render_frame(cx);
            t
        })
        .unwrap();
    cx.run_until_parked();
    t
}

/// Ticks until the capture writes or fails, at most `max` frames; the ticks it took.
fn run(
    cx: &mut TestAppContext,
    h: AnyWindowHandle,
    frame: &Entity<TasksFrame>,
    c: &mut Capture,
    max: usize,
) -> (Tick, usize) {
    for n in 1..=max {
        match tick(cx, h, frame, c) {
            t @ (Tick::Wrote(_) | Tick::Failed(_)) => return (t, n),
            _ => {}
        }
    }
    panic!("the capture neither wrote nor failed in {max} frames");
}

// ── Tests ────────────────────────────────────────────────────────────────────

#[test]
fn every_scene_reads_in_the_shared_step_vocabulary() {
    let file = parity::load_scenes(&parity::scenes_path()).expect("e2e/parity/scenes.json reads");
    assert!(file.scenes.len() >= 20, "the NV-1 list has its scenes");
    assert_eq!(file.now, "2026-10-09T13:00:00Z");
    assert_eq!(file.timezone, "Europe/Warsaw");
    for s in &file.scenes {
        assert!(!s.native.steps.is_empty(), "{} has native steps", s.id);
        assert!(
            file.looks.contains_key(&s.look),
            "{} names a known look",
            s.id
        );
    }
}

#[gpui::test]
fn a_scene_drives_the_app_to_its_state(cx: &mut TestAppContext) {
    // Website as a list, PAR-1 open in the detail pane (the scene list's own recipe).
    let (h, frame) = mount(cx, "drive", true);
    let dir = folder("drive-out");
    let (mut c, _) = capture(scene("project-list-grouped"), &dir);
    let (t, _) = run(cx, h, &frame, &mut c, 40);
    assert!(matches!(t, Tick::Wrote(_)), "{t:?}");
    assert_eq!(frame.read_with(cx, |f, _| f.place()), "p1");
    assert_eq!(
        frame.read_with(cx, |f, _| f.cursor().map(str::to_string)),
        Some("t1".to_string()),
        "PAR-1 is the task open in the detail pane"
    );
    assert_eq!(
        frame.read_with(cx, |f, cx| f.list().read(cx).display().layout),
        TaskLayout::List
    );

    // Website as a board.
    let (mut c, _) = capture(scene("project-board"), &dir);
    let (t, _) = run(cx, h, &frame, &mut c, 40);
    assert!(matches!(t, Tick::Wrote(_)), "{t:?}");
    assert_eq!(
        frame.read_with(cx, |f, cx| f.list().read(cx).display().layout),
        TaskLayout::Board
    );

    // All tasks with the Website group folded, through the List's own fold.
    let (mut c, _) = capture(
        scene_of(
            "all-folded",
            serde_json::json!([
                { "do": "place", "place": "all" },
                { "do": "fold", "group": "Website" }
            ]),
        ),
        &dir,
    );
    let (t, _) = run(cx, h, &frame, &mut c, 40);
    assert!(matches!(t, Tick::Wrote(_)), "{t:?}");
    assert_eq!(frame.read_with(cx, |f, _| f.place()), "all");
    assert_eq!(
        frame.read_with(cx, |f, cx| f.list().read(cx).group_folded("Website")),
        Some(true)
    );

    // A step that names nothing in the workspace fails the scene, never captures a wrong picture.
    let (mut c, wrote) = capture(
        scene_of(
            "nowhere",
            serde_json::json!([{ "do": "place", "project": "No such project" }]),
        ),
        &dir,
    );
    let (t, _) = run(cx, h, &frame, &mut c, 40);
    assert!(matches!(t, Tick::Failed(_)), "{t:?}");
    assert!(wrote.borrow().is_empty());
}

#[gpui::test]
fn the_frozen_clock_reaches_every_view(cx: &mut TestAppContext) {
    let now = parity::frozen_now("2026-10-09T13:00:00Z", "Europe/Warsaw").unwrap();
    assert_eq!(
        (now.hour(), now.minute()),
        (15, 0),
        "13:00Z is 15:00 in Warsaw"
    );
    parity::freeze_clock(now.clone());
    assert!(parity::frozen_now("yesterday", "Europe/Warsaw").is_err());
    assert!(parity::frozen_now("2026-10-09T13:00:00Z", "Mars/Olympus").is_err());

    assert_eq!(moduo_ui::clock::now(), now);
    assert_eq!(moduo_tasks_ui::words::clock().now, now);
    assert_eq!(
        moduo_ui::primitives::device_today(),
        moduo_ui::civil::date(2026, 10, 9)
    );

    let (_, frame) = mount(cx, "clock", true);
    cx.update(|cx| {
        let f = frame.read(cx);
        assert_eq!(f.list().read(cx).clock().now, now, "the List");
        assert_eq!(f.detail().read(cx).clock().now, now, "the detail pane");
        assert_eq!(f.board().read(cx).clock().now, now, "the Board");
        assert_eq!(f.timeline().read(cx).clock().now, now, "the Timeline");
        assert_eq!(f.focus().read(cx).clock().now, now, "Focus");
    });
}

#[gpui::test]
fn the_snapshot_is_written_after_the_frame_settles(cx: &mut TestAppContext) {
    // Only the device copy so far: the server has not answered.
    let (h, frame) = mount(cx, "settle", false);
    let dir = folder("settle-out");
    let (mut c, wrote) = capture(scene("inbox-list"), &dir);
    for _ in 0..12 {
        let t = tick(cx, h, &frame, &mut c);
        assert!(
            matches!(t, Tick::Waiting),
            "nothing plays before the sync: {t:?}"
        );
    }
    assert!(
        wrote.borrow().is_empty(),
        "nothing is written while the store fills"
    );
    assert!(!dir.join("inbox-list.png").exists());

    // The sync is in: the scene plays, the frames go quiet, then the picture is written once.
    frame.update(cx, |f, cx| f.set_snapshot(snap(true), cx));
    let (t, ticks) = run(cx, h, &frame, &mut c, 40);
    let path = dir.join("inbox-list.png");
    assert!(matches!(&t, Tick::Wrote(p) if *p == path), "{t:?}");
    assert!(
        ticks > parity::QUIET_FRAMES,
        "written only after {} quiet frames, took {ticks}",
        parity::QUIET_FRAMES
    );
    assert_eq!(*wrote.borrow(), vec![path.clone()]);
    assert!(path.exists());
    assert_eq!(frame.read_with(cx, |f, _| f.place()), "inbox");

    // Done means done: later frames write nothing more.
    let t = tick(cx, h, &frame, &mut c);
    assert!(matches!(t, Tick::Done), "{t:?}");
    assert_eq!(wrote.borrow().len(), 1);
}

#[test]
fn parity_is_a_preset_of_the_agent_login() {
    assert_eq!(
        moduo_app::agent_login::resolve(Some("parity"), false),
        Some(("parity@moduo.local".into(), "localparity".into()))
    );
    assert_eq!(moduo_app::agent_login::resolve(Some("parity"), true), None);
}
