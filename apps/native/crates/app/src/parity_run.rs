//! The headless parity player (NV-3, the `parity` feature): the app's own window state in a Rune
//! runtime at the scene's size and scale, ticked frame by frame against the local stack, then
//! drawn offscreen the way `--snap` draws it. See `parity` for what a run is.
//!
//! The traps: the scene waits for the store's settled flag (the server answered and the rest is
//! read), never a sleep; a step that finds nothing fails the run (exit 4) rather than capture a
//! wrong picture; a run that never gets there stops at the watchdog (exit 5).

use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use moduo_auth::{MemoryStore, SessionStore};
use moduo_config::backend::Backend;
use moduo_tasks_core::display::TaskLayout;
use moduo_tasks_ui::ui::UiRequest;
use moduo_tasks_ui::TasksHost;
use moduo_ui::rune::render::{write_png, Gpu, Offscreen, Renderer, OFFSCREEN_FORMAT};
use moduo_ui::rune::{Env, Runtime};

use crate::parity::{self, Run, Step, QUIET_FRAMES};
use crate::window::{self, AppState, Conn};

type Rt = Runtime<AppState>;

/// Frames a pressing step waits for its element to be drawn.
const FIND_FRAMES: usize = 120;
/// Frames drawn after the quiet frames, so a reduced-motion fade has ended.
const STILL_FRAMES: usize = 20;
/// The whole run, by the wall clock.
const RUN_LIMIT: Duration = Duration::from_secs(180);
const DT: f64 = 1.0 / 60.0;

/// Runs a capture from the environment; the process's exit code.
pub fn main(backend: &Backend, data_dir: &Path) -> i32 {
    let run = match parity::from_env() {
        Some(Ok(run)) => run,
        Some(Err(e)) => return fail(&e, 2),
        None => return 0,
    };
    // It signs in as the parity person and presses things: never on a real backend.
    if backend.is_cloud() {
        return fail("a parity capture runs on the local stack only", 2);
    }
    moduo_ui::clock::freeze(run.now.clone());
    // The web capture's locale ("en-US"): the device clock reads as its.
    moduo_ui::region::pin_device_locale("en-US");
    moduo_ui::theme::set_appearance(
        run.look
            .prefs()
            .to_appearance()
            .prefers_reduced_motion(true),
    );
    moduo_ui::theme::hide_caret();
    parity::set_hold(run.scene.native.steps.first() == Some(&Step::Hold));
    let Some((email, password)) = crate::agent_login::from_env(false) else {
        return fail("MODUO_SCENE needs MODUO_AGENT_LOGIN=parity", 2);
    };
    let sessions: Arc<dyn SessionStore> = Arc::new(MemoryStore::default());
    let auth = moduo_auth::Auth::new(
        &backend.url,
        &backend.publishable_key,
        sessions,
        Arc::new(moduo_auth::SystemClock),
    )
    .with_password_login(&email, &password);
    let conn = Conn::with_auth(
        Arc::new(auth),
        &backend.url,
        &backend.publishable_key,
        data_dir,
    );
    let state = AppState::new(crate::runtime::Io::new(), Some(conn), Some(data_dir), false);
    let dark = run.look.theme != "light";
    let mut rt = Runtime::new(state, window::view, run.size, Env::new(dark, run.scale));
    rt.poll = Some(window::poll);
    rt.on_key = Some(window::on_key);
    rt.set_system_reduced_motion(true);
    let (sans, mono) = moduo_ui::fonts::FAMILIES;
    rt.update(|_, tx| {
        for face in moduo_ui::fonts::FACES {
            tx.add_font(*face);
        }
        tx.set_font_families(sans, mono);
    });
    tracing::info!(scene = %run.scene.id, "parity: capturing");
    match play(&mut rt, &run) {
        Ok(()) => 0,
        Err((why, code)) => fail(&format!("scene {}: {why}", run.scene.id), code),
    }
}

fn fail(why: &str, code: i32) -> i32 {
    tracing::error!("parity: {why}");
    eprintln!("moduo parity: {why}");
    code
}

fn shown(rt: &Rt, key: &str) -> bool {
    rt.elements()
        .iter()
        .any(|e| e.key.as_deref() == Some(key) && !e.exiting)
}

/// The store's settled flag: the server answered, the rest is read, nothing waits to go out, no
/// link is being followed, and the open task's thread and its people are read (NV-12).
fn ready(s: &mut AppState) -> Result<bool, String> {
    if parity::holds() {
        return Ok(s.chrome_ref().is_some_and(|c| c.tasks.is_some()));
    }
    let Some(slot) = s.chrome_ref().and_then(|c| c.tasks.as_ref()) else {
        return Ok(false);
    };
    let t = &slot.ui;
    let snap = &t.ctx.snapshot;
    if let Some(e) = &snap.error {
        return Err(format!("the store failed: {e}"));
    }
    if std::env::var_os("MODUO_PARITY_DEBUG").is_some() {
        eprintln!(
            "parity: loaded {} rest {} cache {} pending {} link {} thread {}",
            snap.loaded,
            snap.rest_loaded,
            snap.from_cache,
            snap.pending,
            slot.opener.settled(),
            t.detail.feed_ready()
        );
    }
    Ok(snap.loaded
        && snap.rest_loaded
        && !snap.from_cache
        && snap.pending == 0
        && slot.opener.settled()
        && slot.people_read
        && t.detail.feed_ready())
}

fn ready_now(rt: &mut Rt) -> Result<bool, String> {
    let mut out = Ok(false);
    rt.update(|s, _| out = ready(s));
    out
}

fn play(rt: &mut Rt, run: &Run) -> Result<(), (String, i32)> {
    let started = Instant::now();
    let tick = |rt: &mut Rt| -> Result<(), (String, i32)> {
        if started.elapsed() > RUN_LIMIT {
            return Err((format!("no picture after {}s", RUN_LIMIT.as_secs()), 5));
        }
        rt.frame(DT);
        std::thread::sleep(Duration::from_millis(8));
        Ok(())
    };
    rt.frame(0.0);
    // Sign-in and the store.
    while !ready_now(rt).map_err(|e| (e, 4))? {
        tick(rt)?;
    }
    rt.pointer_leave();
    for (n, step) in run.scene.native.steps.iter().enumerate() {
        // A surface opens on what is drawn now: let the place and layout before it settle
        // (a row menu opens at the pointer, over whichever row is there).
        if matches!(step, Step::Open { .. }) {
            let mut quiet = 0;
            while quiet < QUIET_FRAMES {
                tick(rt)?;
                quiet = if ready_now(rt).map_err(|e| (e, 4))? {
                    quiet + 1
                } else {
                    0
                };
            }
            for _ in 0..STILL_FRAMES * 3 {
                tick(rt)?;
            }
        }
        let mut tries = 0;
        loop {
            match step_once(rt, step) {
                Ok(true) => break,
                Ok(false) if tries < FIND_FRAMES => tries += 1,
                Ok(false) => {
                    return Err((format!("step {}: nothing to press for {step:?}", n + 1), 4))
                }
                Err(e) => return Err((format!("step {}: {e}", n + 1), 4)),
            }
            tick(rt)?;
        }
        tick(rt)?;
    }
    if !run
        .scene
        .native
        .steps
        .iter()
        .any(|s| matches!(s, Step::Hover { .. }))
    {
        rt.pointer_leave();
    }
    let mut quiet = 0;
    while quiet < QUIET_FRAMES {
        tick(rt)?;
        quiet = if ready_now(rt).map_err(|e| (e, 4))? {
            quiet + 1
        } else {
            0
        };
    }
    for _ in 0..STILL_FRAMES {
        tick(rt)?;
    }
    let path = run.dir.join(format!("{}.png", run.scene.id));
    write_picture(rt, run, &path).map_err(|e| (format!("the picture was not written: {e}"), 4))?;
    tracing::info!(path = %path.display(), "parity: written");
    println!("{}", path.display());
    Ok(())
}

/// The frame drawn offscreen (as `--snap` draws it) and, beside it (`<scene>.boxes.json`),
/// every keyed element's box in points: the report compares the regions' boxes with the web's.
fn write_picture(rt: &mut Rt, run: &Run, path: &Path) -> Result<(), String> {
    let (w, h) = (
        (run.size.0 * run.scale).round() as u32,
        (run.size.1 * run.scale).round() as u32,
    );
    let gpu = Gpu::headless();
    let mut renderer = Renderer::new(&gpu.device, OFFSCREEN_FORMAT);
    let target = Offscreen::new(&gpu.device, w, h);
    rt.frame(DT);
    renderer.render_runtime_to_offscreen(&gpu.device, &gpu.queue, &target, rt);
    let rgba = target.read(&gpu.device);
    write_png(path, w, h, &rgba).map_err(|e| format!("{}: {e}", path.display()))?;
    let mut boxes = serde_json::Map::new();
    for e in rt.elements() {
        let Some(key) = e.key.filter(|_| !e.exiting) else {
            continue;
        };
        if let Some(([x, y, width, height], _)) = rt.presented(&key) {
            let b = serde_json::json!({ "x": x, "y": y, "width": width, "height": height });
            boxes.insert(key, b);
        }
    }
    let out = path.with_extension("boxes.json");
    let json = serde_json::to_string_pretty(&boxes).map_err(|e| e.to_string())?;
    std::fs::write(&out, json).map_err(|e| format!("{}: {e}", out.display()))
}

/// The task a handle names ("PAR-1"), by its number.
fn task_by_handle(s: &mut AppState, handle: &str) -> Result<String, String> {
    let number = handle
        .rsplit_once('-')
        .and_then(|(_, n)| n.parse::<i64>().ok())
        .ok_or_else(|| format!("{handle:?} is not a task handle"))?;
    let snap = s.tasks().ctx.snapshot.clone();
    snap.tasks
        .iter()
        .chain(snap.archived_tasks.iter())
        .find(|t| t.number == Some(number))
        .map(|t| t.id.clone())
        .ok_or_else(|| format!("no task {handle}"))
}

/// Runs `f` on the window's state inside a handler turn.
fn with<T>(rt: &mut Rt, f: impl FnOnce(&mut AppState) -> T) -> T {
    let mut f = Some(f);
    let mut out = None;
    rt.update(|s, _| out = f.take().map(|f| f(s)));
    out.expect("update runs its closure")
}

fn press(rt: &mut Rt, key: &str, secondary: bool) -> bool {
    let Some((x, y)) = rt.find(key).filter(|_| shown(rt, key)) else {
        return false;
    };
    if secondary {
        rt.pointer_move(x, y);
        rt.secondary_down(x, y);
        rt.secondary_up(x, y);
        true
    } else {
        // Clipped (scrolled out of its pane) or covered: not pressable yet.
        rt.try_click(key).is_ok()
    }
}

/// One step through the app's own actions. Ok(false): its element isn't drawn yet.
fn step_once(rt: &mut Rt, step: &Step) -> Result<bool, String> {
    match step {
        Step::Place {
            place,
            project,
            view,
        } => with(rt, |s| {
            let snap = s.tasks().ctx.snapshot.clone();
            let target = if let Some(place) = place {
                place.clone()
            } else if let Some(name) = project {
                snap.buckets
                    .iter()
                    .find(|b| !b.is_system && b.name == *name)
                    .map(|b| b.id.clone())
                    .ok_or_else(|| format!("no project {name:?}"))?
            } else if let Some(name) = view {
                let id = snap
                    .views
                    .iter()
                    .find(|v| v.get("name").and_then(|n| n.as_str()) == Some(name))
                    .and_then(|v| v.get("id").and_then(|i| i.as_str()))
                    .ok_or_else(|| format!("no saved view {name:?}"))?;
                format!("view:{id}")
            } else {
                return Err("a place step names a place, a project or a view".into());
            };
            // The web scene loads its place's URL fresh: no selection carried in.
            let t = s.tasks();
            // A view's link opens it as the rail does: its Filter and Display come with it.
            let is_view = view.is_some() && place.is_none() && project.is_none();
            t.act(|t| {
                t.select(None);
                if is_view {
                    t.views.open(&target, &t.ctx, &mut t.out);
                } else {
                    t.pick(&target);
                }
            });
            // A fresh load lands on the first row.
            if t.cursor().is_none() {
                let first = t.list.order().into_iter().next();
                t.act(|t| t.select(first));
            }
            Ok(true)
        }),
        Step::Layout { layout } => {
            let layout = match layout.as_str() {
                "list" => TaskLayout::List,
                "board" => TaskLayout::Board,
                "timeline" => TaskLayout::Timeline,
                other => return Err(format!("no layout {other:?}")),
            };
            with(rt, |s| {
                s.tasks()
                    .act(|t| t.list.set_layout(layout, &t.ctx, &mut t.out));
            });
            Ok(true)
        }
        Step::Select { task } => with(rt, |s| {
            let id = task_by_handle(s, task)?;
            s.tasks().act(|t| t.select(Some(id)));
            Ok(true)
        }),
        Step::Fold { group } => with(rt, |s| {
            let mut found = false;
            s.tasks()
                .act(|t| found = t.list.fold_group(group, &t.ctx, &mut t.out));
            found
                .then_some(true)
                .ok_or_else(|| format!("no group {group:?} in this list"))
        }),
        Step::Module { module } if module == "tasks" => Ok(true),
        // Another tab: its placeholder, pressed as a person would (NV-6).
        Step::Module { module } => Ok(press(rt, &format!("module-tab-{module}"), false)),
        Step::Open { surface, task } => {
            let id = match task {
                Some(h) => Some(with(rt, |s| task_by_handle(s, h))?),
                None => None,
            };
            let ask = |rt: &mut Rt, r: UiRequest| {
                with(rt, |s| {
                    s.tasks().act(|t| t.out.request(r));
                });
                Ok(true)
            };
            match surface.as_str() {
                "full-page" => ask(rt, UiRequest::OpenPage(id.ok_or("full-page needs a task")?)),
                "time-report" => {
                    let place = with(rt, |s| s.tasks().place().to_string());
                    ask(rt, UiRequest::TimeReport(place))
                }
                // The Templates place is the page itself: the web opens no dialog on it.
                "templates" => Ok(true),
                "import-tasks" => ask(rt, UiRequest::OpenImport),
                "quick-add" => {
                    let place = with(rt, |s| s.tasks().place().to_string());
                    ask(
                        rt,
                        UiRequest::OpenCapture {
                            place,
                            queue: false,
                        },
                    )
                }
                // "+ New project" sits under the rail's fold: scroll it in first, then press it.
                "new-project" => {
                    if press(rt, "rail-new-project", false) {
                        return Ok(true);
                    }
                    Ok(scroll_into(rt, "tasks-rail", "rail-new-project") && false)
                }
                _ => {
                    let (target, secondary) = parity::surface_target(surface, id.as_deref())?;
                    Ok(press(rt, &target, secondary))
                }
            }
        }
        // Set at start (`parity::holds`): the views never take the store's data. The web's held
        // page opens the Inbox (its path): so does this one.
        Step::Hold => {
            with(rt, |s| {
                s.tasks().act(|t| t.pick("inbox"));
            });
            Ok(true)
        }
        Step::Hover { target } => {
            let Some((x, y)) = rt.find(target) else {
                return Ok(false);
            };
            rt.pointer_move(x, y);
            Ok(true)
        }
        Step::Scroll { region, to } => {
            let region = match region.as_str() {
                "detail" => "detail-panel",
                other => return Err(format!("no native region {other:?} to scroll")),
            };
            let to = match to.as_str() {
                "comments" => "feed-filter",
                other => return Err(format!("no native part {other:?} to scroll to")),
            };
            // The part's top at the pane's top, as the web's scrollIntoView puts it.
            let (Some(([_, y, _, _], _)), Some(([_, ty, _, _], _))) =
                (rt.presented(region), rt.presented(to))
            else {
                return Ok(false);
            };
            if ty <= y + 1.0 {
                return Ok(true);
            }
            // It stopped moving: the pane is at its end.
            Ok(!scroll_toward(rt, region, to, ty - y))
        }
    }
}

/// Wheels the pane `region` so the part `to` moves up by at most `by` points; whether it moved.
fn scroll_toward(rt: &mut Rt, region: &str, to: &str, by: f32) -> bool {
    let (Some(([x, y, w, h], _)), Some(([_, before, _, _], _))) =
        (rt.presented(region), rt.presented(to))
    else {
        return false;
    };
    let step = by.clamp(1.0, 400.0);
    for dy in [step, -step] {
        rt.wheel(x + w / 2.0, y + h / 2.0, dy);
        rt.frame(DT);
        let after = rt.presented(to).map_or(before, |(r, _)| r[1]);
        if after < before - 0.5 {
            return true;
        }
        if after > before + 0.5 {
            // The other way: back where it was.
            rt.wheel(x + w / 2.0, y + h / 2.0, -dy);
            rt.frame(DT);
        }
    }
    false
}

/// Scrolls `to` fully into the pane `region` (its bottom edge in view); whether it is.
fn scroll_into(rt: &mut Rt, region: &str, to: &str) -> bool {
    let (Some(([_, y, _, h], _)), Some(([_, ty, _, th], _))) =
        (rt.presented(region), rt.presented(to))
    else {
        return false;
    };
    let over = ty + th - (y + h);
    over <= 0.0 || !scroll_toward(rt, region, to, over)
}
