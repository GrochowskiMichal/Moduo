//! The native side of the parity capture (NV-3, `specs/native-visual-parity.md`): with
//! `MODUO_SCENE=<id> MODUO_SNAPSHOT=<dir>` (and `MODUO_AGENT_LOGIN=parity`) the app signs in, waits
//! for the store to settle, plays the scene's `native.steps` from `e2e/parity/scenes.json` with the
//! app's own actions, waits for quiet frames, writes `<dir>/<scene>.png` from the window's own frame
//! and quits. `MODUO_NOW` and `MODUO_TZ` (default: the scene list's) freeze the clock every view
//! reads; the scene's look is applied over the saved one, with motion reduced.
//!
//! The step vocabulary is the shared one (`scripts/parity/scenes.ts`). Steps that press something
//! (open, hover, scroll) need the dev-only `parity` feature, which turns on `moduo-ui`'s test
//! hands and `Window::render_to_image`: `cargo run -p moduo-app --features parity`. Run each
//! capture with its own `HOME` for a fresh device folder; a parity run never syncs preferences, so
//! a fold one scene makes never reaches the next.
//!
//! The traps: the scene waits for the store's settled flag (the server answered and the rest is
//! read), never a sleep; a step that finds nothing fails the run (exit 4) rather than capture a
//! wrong picture; the feature must not reach a release build.

#[cfg(all(feature = "parity", not(debug_assertions)))]
compile_error!("the `parity` feature is for dev builds only: it must not reach a release build");

use std::cell::RefCell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::rc::Rc;

use jiff::tz::TimeZone;
use jiff::{Timestamp, ZonedDateTime};
use moduo_tasks_core::display::TaskLayout;
use moduo_ui::gpui::{App, Entity, Global, Window};
use serde::Deserialize;

use crate::tasks_frame::TasksFrame;

/// Frames that must pass with the store settled after the last step before the picture is taken.
pub const QUIET_FRAMES: usize = 3;
/// Frames a pressing step waits for its element to be drawn.
const FIND_FRAMES: usize = 120;
/// Frames the run waits for sign-in and the store (about two minutes at 60 Hz).
const WAIT_FRAMES: usize = 60 * 120;
/// The whole run, by the wall clock.
const RUN_LIMIT: std::time::Duration = std::time::Duration::from_secs(180);

/// One look: `looks` in the scene list.
#[derive(Clone, Debug, Deserialize)]
pub struct Look {
    pub theme: String,
    pub density: String,
    pub radius: String,
    /// The sweep's shade (NV-19); none is the app's default, black.
    #[serde(default)]
    pub shade: Option<String>,
    /// The sweep's accent (NV-19); none is the app's default, mono.
    #[serde(default)]
    pub accent: Option<String>,
}

impl Look {
    /// The look as the app's appearance, the same keys the web player stores
    /// (`scripts/parity/scenes.ts` `appearanceOf`): "default" radius is the app's default, soft.
    pub fn prefs(&self) -> crate::prefs::AppearancePrefs {
        let radius = if self.radius == "default" {
            "soft"
        } else {
            &self.radius
        };
        crate::prefs::AppearancePrefs {
            theme: self.theme.clone(),
            shade: self.shade.clone().unwrap_or_else(|| "black".into()),
            accent: self.accent.clone().unwrap_or_else(|| "mono".into()),
            density: self.density.clone(),
            radius: radius.into(),
            ..Default::default()
        }
    }
}

/// `e2e/parity/scenes.json`, the parts the native side reads.
#[derive(Clone, Debug, Deserialize)]
pub struct ScenesFile {
    pub now: String,
    pub timezone: String,
    pub looks: HashMap<String, Look>,
    pub scenes: Vec<Scene>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Scene {
    pub id: String,
    #[serde(default = "default_look")]
    pub look: String,
    /// A window of its own (logical px), e.g. a narrow centre (NV-9).
    #[serde(default)]
    pub window: Option<SceneWindow>,
    pub native: NativeRecipe,
}

#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
pub struct SceneWindow {
    pub width: f32,
    pub height: f32,
}

fn default_look() -> String {
    "default".into()
}

#[derive(Clone, Debug, Deserialize)]
pub struct NativeRecipe {
    pub steps: Vec<Step>,
}

/// One step, in the vocabulary both players share (`STEP_KINDS` in `scripts/parity/scenes.ts`).
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(tag = "do", rename_all = "lowercase")]
pub enum Step {
    Place {
        place: Option<String>,
        project: Option<String>,
        view: Option<String>,
    },
    Layout {
        layout: String,
    },
    Select {
        task: String,
    },
    Fold {
        group: String,
    },
    Open {
        surface: String,
        task: Option<String>,
    },
    Hover {
        target: String,
    },
    Module {
        module: String,
    },
    Scroll {
        region: String,
        to: String,
    },
    /// Holds the scene mid-load: the store's data never lands (NV-20, the loading scene).
    Hold,
}

/// The scene list: `MODUO_SCENES`, else the repository's.
pub fn scenes_path() -> PathBuf {
    std::env::var_os("MODUO_SCENES")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../../e2e/parity/scenes.json")
        })
}

pub fn load_scenes(path: &Path) -> Result<ScenesFile, String> {
    let raw = std::fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
    serde_json::from_str(&raw).map_err(|e| format!("{}: {e}", path.display()))
}

/// The frozen instant: an RFC 3339 time read in an IANA zone.
pub fn frozen_now(now: &str, zone: &str) -> Result<ZonedDateTime, String> {
    let at: Timestamp = now
        .parse()
        .map_err(|e| format!("MODUO_NOW {now:?} is not an RFC 3339 time: {e}"))?;
    let tz = TimeZone::get(zone).map_err(|e| format!("MODUO_TZ {zone:?} is not a zone: {e}"))?;
    Ok(at.to_zoned_datetime(tz))
}

/// Stops every view's clock at `now` for the rest of the process.
pub fn freeze_clock(now: ZonedDateTime) {
    if !moduo_ui::clock::freeze(now) {
        tracing::warn!("parity: the clock was already frozen");
    }
}

/// What presses things: `moduo-ui`'s test hands, in a `parity` build.
#[derive(Clone, Copy)]
pub struct Hands {
    pub click: fn(&mut Window, &str, bool, &mut App) -> bool,
    pub hover: fn(&mut Window, &str, &mut App) -> bool,
    pub scroll_to: fn(&mut Window, &str, &str, &mut App) -> bool,
    /// Whether an element shows in the last frame.
    pub shown: fn(&Window, &str) -> bool,
    /// The pointer off the window.
    pub park: fn(&mut Window, &mut App),
}

#[cfg(feature = "parity")]
pub fn hands() -> Hands {
    Hands {
        click: moduo_ui::capture::click,
        hover: moduo_ui::capture::hover,
        scroll_to: moduo_ui::capture::scroll_to,
        shown: moduo_ui::capture::shown,
        park: moduo_ui::capture::park,
    }
}

/// Writes the picture: the window's own frame in a `parity` build.
pub type Writer = Box<dyn FnMut(&Window, &Path) -> Result<(), String>>;

/// What one frame of the capture did.
#[derive(Clone, Debug, PartialEq)]
pub enum Tick {
    /// Signing in, or the store is still filling.
    Waiting,
    /// A step ran (or waits for its element).
    Playing,
    /// The steps are done; frames go quiet.
    Settling,
    Wrote(PathBuf),
    Failed(String),
    /// After the picture: nothing more.
    Done,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Phase {
    Store,
    Steps,
    Settle,
    Done,
}

/// The store's settled flag: the server answered, the rest is read, nothing waits to go out, and
/// no link is being followed.
pub fn settled(frame: &TasksFrame) -> bool {
    let s = frame.snapshot();
    s.loaded
        && s.rest_loaded
        && !s.from_cache
        && s.pending == 0
        && s.error.is_none()
        && frame.opener().settled()
}

/// The open task's thread and the people who wrote it are read (only with a server to read them
/// from: a test frame has none).
fn thread_ready(frame: &Entity<TasksFrame>, cx: &App) -> bool {
    cx.try_global::<crate::tasks_frame::TasksConnection>()
        .is_none()
        || frame.read(cx).detail().read(cx).thread_ready()
}

/// One scene's capture, ticked once per drawn frame.
pub struct Capture {
    scene: Scene,
    dir: PathBuf,
    writer: Writer,
    hands: Option<Hands>,
    phase: Phase,
    next: usize,
    tries: usize,
    quiet: usize,
    waited: usize,
}

impl Capture {
    pub fn new(scene: Scene, dir: PathBuf, writer: Writer, hands: Option<Hands>) -> Self {
        Self {
            scene,
            dir,
            writer,
            hands,
            phase: Phase::Store,
            next: 0,
            tries: 0,
            quiet: 0,
            waited: 0,
        }
    }

    fn park(&self, window: &mut Window, cx: &mut App) {
        if let Some(h) = self.hands {
            (h.park)(window, cx);
        }
    }

    fn fail(&mut self, why: String) -> Tick {
        self.phase = Phase::Done;
        Tick::Failed(format!("scene {}: {why}", self.scene.id))
    }

    /// A frame with no Tasks frame yet (signing in): waits, within the run's limit.
    pub fn no_frame(&mut self) -> Tick {
        self.waited += 1;
        if self.waited > WAIT_FRAMES {
            return self.fail("Tasks never opened (sign-in?)".into());
        }
        Tick::Waiting
    }

    pub fn tick(&mut self, frame: &Entity<TasksFrame>, window: &mut Window, cx: &mut App) -> Tick {
        if self.phase == Phase::Done {
            return Tick::Done;
        }
        if let Some(e) = frame.read(cx).snapshot().error.clone() {
            return self.fail(format!("the store failed: {e}"));
        }
        // The open task's thread and the people who wrote it are read too (NV-12).
        let ready = holds(cx) || (settled(frame.read(cx)) && thread_ready(frame, cx));
        match self.phase {
            Phase::Done => Tick::Done,
            Phase::Store if !ready => {
                self.waited += 1;
                if self.waited > WAIT_FRAMES {
                    return self.fail("the store never settled".into());
                }
                Tick::Waiting
            }
            Phase::Store | Phase::Steps => {
                if self.phase == Phase::Store {
                    // No pointer over the window unless the scene hovers something.
                    self.park(window, cx);
                    // Every scene sets its content size: the window opened at the default size
                    // can come out a point taller (the title bar's height rounds), and both
                    // pictures must be exactly the scene's size.
                    let target = match self.scene.window {
                        Some(s) => moduo_ui::gpui::size(
                            moduo_ui::gpui::px(s.width),
                            moduo_ui::gpui::px(s.height),
                        ),
                        None => crate::window::default_size(),
                    };
                    if window.viewport_size() != target {
                        window.resize(target);
                    }
                }
                self.phase = Phase::Steps;
                let Some(step) = self.scene.native.steps.get(self.next).cloned() else {
                    self.phase = Phase::Settle;
                    self.quiet = 0;
                    let hovers = self
                        .scene
                        .native
                        .steps
                        .iter()
                        .any(|s| matches!(s, Step::Hover { .. }));
                    if !hovers {
                        self.park(window, cx);
                    }
                    return Tick::Settling;
                };
                match play(&step, frame, self.hands, window, cx) {
                    Ok(true) => {
                        self.next += 1;
                        self.tries = 0;
                        Tick::Playing
                    }
                    Ok(false) if self.tries < FIND_FRAMES => {
                        self.tries += 1;
                        Tick::Playing
                    }
                    Ok(false) => self.fail(format!(
                        "step {}: nothing to press for {step:?}",
                        self.next + 1
                    )),
                    Err(e) => self.fail(format!("step {}: {e}", self.next + 1)),
                }
            }
            Phase::Settle if !ready => {
                self.quiet = 0;
                Tick::Settling
            }
            Phase::Settle => {
                self.quiet += 1;
                if self.quiet < QUIET_FRAMES {
                    return Tick::Settling;
                }
                let path = self.dir.join(format!("{}.png", self.scene.id));
                match (self.writer)(window, &path) {
                    Ok(()) => {
                        self.phase = Phase::Done;
                        Tick::Wrote(path)
                    }
                    Err(e) => self.fail(format!("the picture was not written: {e}")),
                }
            }
        }
    }
}

/// The task a handle names ("PAR-1"): its number, under the workspace's key when it is known.
fn task_by_handle(frame: &TasksFrame, handle: &str) -> Result<String, String> {
    let (key, number) = handle
        .rsplit_once('-')
        .and_then(|(k, n)| Some((k, n.parse::<i64>().ok()?)))
        .ok_or_else(|| format!("{handle:?} is not a task handle"))?;
    let known = frame
        .opener()
        .task_key_for(frame.workspace())
        .and_then(|k| k.key.clone());
    if known
        .as_deref()
        .is_some_and(|k| !k.eq_ignore_ascii_case(key))
    {
        return Err(format!("{handle:?} is not in this workspace"));
    }
    let snap = frame.snapshot();
    snap.tasks
        .iter()
        .chain(snap.archived_tasks.iter())
        .find(|t| t.number == Some(number))
        .map(|t| t.id.clone())
        .ok_or_else(|| format!("no task {handle}"))
}

/// The element a surface opens from, and whether it opens on the secondary button.
fn surface_target(surface: &str, task: Option<&str>) -> Result<(String, bool), String> {
    let row = |suffix: &str| {
        task.map(|id| format!("{}{suffix}", moduo_tasks_ui::row::row_id(id)))
            .ok_or_else(|| format!("{surface} needs a task"))
    };
    Ok(match surface {
        "row-menu" => (row("")?, true),
        "status-picker" => (row("-glyph")?, true),
        "date-picker" => (row("-date")?, false),
        "filter-menu" => ("filter-menu-trigger".into(), false),
        "display-menu" => ("display-menu-trigger".into(), false),
        other => return Err(format!("no native recipe for the surface {other:?}")),
    })
}

/// One step through the app's own actions. Ok(false): its element isn't drawn yet.
pub fn play(
    step: &Step,
    frame: &Entity<TasksFrame>,
    hands: Option<Hands>,
    window: &mut Window,
    cx: &mut App,
) -> Result<bool, String> {
    let need =
        || hands.ok_or_else(|| "pressing steps need a `--features parity` build".to_string());
    match step {
        Step::Place {
            place,
            project,
            view,
        } => {
            let snap = frame.read(cx).snapshot();
            // The web scene loads its place's URL fresh: no selection carried in from the start.
            frame.update(cx, |f, cx| f.select(None, cx));
            if let Some(place) = place {
                frame.update(cx, |f, cx| f.pick(place, cx));
            } else if let Some(name) = project {
                let id = snap
                    .buckets
                    .iter()
                    .chain(snap.archived_buckets.iter())
                    .find(|b| !b.is_system && b.name == *name)
                    .map(|b| b.id.clone())
                    .ok_or_else(|| format!("no project {name:?}"))?;
                frame.update(cx, |f, cx| f.pick(&id, cx));
            } else if let Some(name) = view {
                let id = crate::tasks_places::views_of(&snap)
                    .into_iter()
                    .find(|v| v.name == *name)
                    .map(|v| v.id)
                    .ok_or_else(|| format!("no saved view {name:?}"))?;
                crate::tasks_places::open_view(&frame.downgrade(), &format!("view:{id}"), cx);
            } else {
                return Err("a place step names a place, a project or a view".into());
            }
            // A fresh load lands on the first row.
            let list = frame.read(cx).list().clone();
            if list.read(cx).cursor().is_none() {
                let first = list.read(cx).order().into_iter().next();
                frame.update(cx, |f, cx| f.select(first, cx));
            }
            Ok(true)
        }
        Step::Layout { layout } => {
            let layout = match layout.as_str() {
                "list" => TaskLayout::List,
                "board" => TaskLayout::Board,
                "timeline" => TaskLayout::Timeline,
                other => return Err(format!("no layout {other:?}")),
            };
            let list = frame.read(cx).list().clone();
            list.update(cx, |l, cx| l.set_layout(layout, window, cx));
            Ok(true)
        }
        Step::Select { task } => {
            let id = task_by_handle(frame.read(cx), task)?;
            frame.update(cx, |f, cx| f.select(Some(id), cx));
            Ok(true)
        }
        Step::Fold { group } => {
            let list = frame.read(cx).list().clone();
            if list.update(cx, |l, cx| l.fold_group(group, window, cx)) {
                Ok(true)
            } else {
                Err(format!("no group {group:?} in this list"))
            }
        }
        Step::Module { module } if module == "tasks" => Ok(true),
        // Another tab: its placeholder, pressed as a person would (NV-6).
        Step::Module { module } => {
            if !crate::chrome::MODULES.iter().any(|r| r.key == module) {
                return Err(format!("no module tab {module:?}"));
            }
            Ok((need()?.click)(
                window,
                &format!("module-tab-{module}"),
                false,
                cx,
            ))
        }
        Step::Open { surface, task } => {
            let id = task
                .as_deref()
                .map(|h| task_by_handle(frame.read(cx), h))
                .transpose()?;
            match surface.as_str() {
                "full-page" => {
                    let id = id.ok_or("full-page needs a task")?;
                    crate::tasks_open::open_page(frame, id, window, cx);
                    Ok(true)
                }
                "time-report" => {
                    let place = frame.read(cx).place();
                    crate::tasks_time::open_project_report(&frame.downgrade(), &place, window, cx);
                    Ok(true)
                }
                // The Templates place is the page itself: the web opens no dialog on it.
                "templates" => Ok(true),
                // "+ New project" sits under the rail's fold: scroll it in first, as the web's
                // click does, then press it.
                // The hairline's ⋯ (Sidebar options), then "Import tasks…" once its menu shows.
                "import-tasks" => {
                    let hands = need()?;
                    if (hands.shown)(window, "rail-import") {
                        return Ok((hands.click)(window, "rail-import", false, cx));
                    }
                    (hands.click)(window, "rail-hairline-more", false, cx);
                    Ok(false)
                }
                "new-project" => {
                    let hands = need()?;
                    if (hands.click)(window, "rail-new-project", false, cx) {
                        return Ok(true);
                    }
                    (hands.scroll_to)(window, "tasks-rail", "rail-new-project", cx);
                    Ok(false)
                }
                "quick-add" => {
                    let list = frame.read(cx).list().clone();
                    let focus = list.update(cx, |l, cx| l.focus_handle(cx));
                    focus.focus(window, cx);
                    window.dispatch_action(Box::new(moduo_tasks_ui::keys::Capture), cx);
                    Ok(true)
                }
                _ => {
                    let (target, secondary) = surface_target(surface, id.as_deref())?;
                    Ok((need()?.click)(window, &target, secondary, cx))
                }
            }
        }
        // Set at start (`HoldLoad`): the frame never takes the store's data. The web's held page
        // opens the Inbox (its path): so does this one.
        Step::Hold => {
            frame.update(cx, |f, cx| f.pick("inbox", cx));
            Ok(true)
        }
        Step::Hover { target } => Ok((need()?.hover)(window, target, cx)),
        Step::Scroll { region, to } => {
            // The thread must be in before the pane is scrolled to it.
            if !thread_ready(frame, cx) {
                return Ok(false);
            }
            let region = match region.as_str() {
                "detail" => "detail-panel",
                other => return Err(format!("no native region {other:?} to scroll")),
            };
            let to = match to.as_str() {
                "comments" => "feed-filter-all",
                other => return Err(format!("no native part {other:?} to scroll to")),
            };
            Ok((need()?.scroll_to)(window, region, to, cx))
        }
    }
}

/// This run's scene and where its picture goes (set at start when `MODUO_SCENE` is).
pub struct ParityRun {
    pub scene: Scene,
    pub dir: PathBuf,
}

impl Global for ParityRun {}

/// A scene that starts with `"hold"`: the Tasks frame keeps its first, empty snapshot, so the
/// picture is the loading state (the web player holds the Tasks reads the same way).
pub struct HoldLoad;

impl Global for HoldLoad {}

/// Whether the Tasks frame must leave the store's data out (a loading scene).
pub fn holds(cx: &App) -> bool {
    cx.has_global::<HoldLoad>()
}

/// Whether this run is a parity capture.
pub fn active(cx: &App) -> bool {
    cx.has_global::<ParityRun>()
}

/// Reads `MODUO_SCENE`, `MODUO_SNAPSHOT`, `MODUO_NOW` and `MODUO_TZ`; freezes the clock and
/// applies the scene's look. Refused on a cloud backend. Nothing when `MODUO_SCENE` is unset; an error to stop on otherwise.
pub fn start(cx: &mut App, is_cloud: bool) -> Result<(), String> {
    let Some(id) = std::env::var("MODUO_SCENE").ok().filter(|s| !s.is_empty()) else {
        return Ok(());
    };
    // It signs in as the parity person and presses things: never on a real backend.
    if is_cloud {
        return Err("a parity capture runs on the local stack only".into());
    }
    if cfg!(not(feature = "parity")) {
        return Err(
            "MODUO_SCENE needs a parity build: cargo run -p moduo-app --features parity".into(),
        );
    }
    let dir = std::env::var_os("MODUO_SNAPSHOT")
        .map(PathBuf::from)
        .ok_or("MODUO_SCENE needs MODUO_SNAPSHOT=<dir> for the picture")?;
    let file = load_scenes(&scenes_path())?;
    let scene = file
        .scenes
        .iter()
        .find(|s| s.id == id)
        .cloned()
        .ok_or_else(|| format!("no parity scene {id:?}"))?;
    let now = std::env::var("MODUO_NOW").unwrap_or_else(|_| file.now.clone());
    let zone = std::env::var("MODUO_TZ").unwrap_or_else(|_| file.timezone.clone());
    freeze_clock(frozen_now(&now, &zone)?);
    // The web capture's locale (`parityUse`: "en-US"): the device clock reads as its.
    moduo_ui::region::pin_device_locale("en-US");
    // `bun run parity --sweep` captures every scene in each look of the list (MODUO_LOOK).
    let look_name = std::env::var("MODUO_LOOK")
        .ok()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| scene.look.clone());
    let look = file
        .looks
        .get(&look_name)
        .ok_or_else(|| format!("no look {look_name:?}"))?;
    let appearance = look.prefs().to_appearance().prefers_reduced_motion(true);
    moduo_ui::theme::set_appearance(cx, appearance);
    moduo_ui::theme::hide_caret(cx);
    tracing::info!(scene = %scene.id, dir = %dir.display(), "parity: capturing");
    if scene.native.steps.first() == Some(&Step::Hold) {
        cx.set_global(HoldLoad);
    }
    cx.set_global(ParityRun { scene, dir });
    Ok(())
}

/// The picture and, beside it (`<scene>.boxes.json`), every findable element's box: the parity
/// report compares the regions' boxes with the web app's.
#[cfg(feature = "parity")]
fn write_picture(window: &Window, path: &Path) -> Result<(), String> {
    moduo_ui::capture::write_png(window, path)?;
    let boxes: serde_json::Map<String, serde_json::Value> = moduo_ui::capture::boxes(window)
        .into_iter()
        .map(|(id, [x, y, width, height])| {
            let b = serde_json::json!({ "x": x, "y": y, "width": width, "height": height });
            (id, b)
        })
        .collect();
    let out = path.with_extension("boxes.json");
    let json = serde_json::to_string_pretty(&boxes).map_err(|e| e.to_string())?;
    std::fs::write(&out, json).map_err(|e| format!("{}: {e}", out.display()))
}

/// Ticks the capture once per drawn frame until it writes (then quits) or fails (exit 4).
/// `find` reaches the Tasks frame once the workspace is open.
pub fn drive(
    find: impl Fn(&App) -> Option<Entity<TasksFrame>> + 'static,
    window: &Window,
    cx: &mut App,
) {
    let Some(run) = cx.try_global::<ParityRun>() else {
        return;
    };
    #[cfg(feature = "parity")]
    let (writer, hands): (Writer, Option<Hands>) = (Box::new(write_picture), Some(hands()));
    #[cfg(not(feature = "parity"))]
    let (writer, hands): (Writer, Option<Hands>) = (
        Box::new(|_: &Window, _: &Path| Err("not a parity build".to_string())),
        None,
    );
    let capture = Rc::new(RefCell::new(Capture::new(
        run.scene.clone(),
        run.dir.clone(),
        writer,
        hands,
    )));
    // A window macOS stops drawing (hidden, occluded) never ticks: the run ends rather than hang.
    cx.spawn(async move |cx| {
        cx.background_executor().timer(RUN_LIMIT).await;
        eprintln!("moduo parity: no picture after {}s", RUN_LIMIT.as_secs());
        std::process::exit(5);
    })
    .detach();
    next_frame(Rc::new(find), capture, window);
}

type Find = Rc<dyn Fn(&App) -> Option<Entity<TasksFrame>>>;

fn next_frame(find: Find, capture: Rc<RefCell<Capture>>, window: &Window) {
    window.on_next_frame(move |window, cx| {
        let tick = match find(cx) {
            Some(frame) => capture.borrow_mut().tick(&frame, window, cx),
            None => capture.borrow_mut().no_frame(),
        };
        match tick {
            Tick::Wrote(path) => {
                tracing::info!(path = %path.display(), "parity: written");
                println!("{}", path.display());
                cx.quit();
            }
            Tick::Failed(why) => {
                tracing::error!("parity: {why}");
                eprintln!("moduo parity: {why}");
                std::process::exit(4);
            }
            Tick::Done => {}
            _ => {
                window.refresh();
                next_frame(find, capture, window);
            }
        }
    });
}
