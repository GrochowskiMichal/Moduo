//! The native side of the parity capture (NV-3, `specs/native-visual-parity.md`): what a scene is
//! (`e2e/parity/scenes.json`), the frozen clock and the look. The headless player that drives the
//! window and writes the picture is `parity::run` (the `parity` feature).
//!
//! `MODUO_SCENE=<id> MODUO_SNAPSHOT=<dir> MODUO_AGENT_LOGIN=parity` (with `MODUO_NOW`, `MODUO_TZ` and
//! `MODUO_LOOK` optional) renders the app headless at the scene's size and scale 2, signs in, waits
//! for the store to settle, plays the scene's `native.steps`, and writes `<dir>/<scene>.png` and
//! `<dir>/<scene>.boxes.json` (every keyed element's box, in points).

#[cfg(feature = "parity")]
pub mod run;

#[cfg(all(feature = "parity", not(debug_assertions)))]
compile_error!("the `parity` feature is for dev builds only: it must not reach a release build");

use std::cell::Cell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

use jiff::tz::TimeZone;
use jiff::{Timestamp, ZonedDateTime};
use serde::Deserialize;

/// Frames that must pass with the store settled after the last step before the picture is taken.
pub const QUIET_FRAMES: usize = 3;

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
    /// The look as the app's appearance (`scripts/parity/scenes.ts` `appearanceOf`): "default"
    /// radius is the app's default, soft.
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

/// The window both sides capture at (logical px and device scale).
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
pub struct SceneWindow {
    pub width: f32,
    pub height: f32,
    #[serde(default)]
    pub scale: Option<f32>,
}

/// `e2e/parity/scenes.json`, the parts the native side reads.
#[derive(Clone, Debug, Deserialize)]
pub struct ScenesFile {
    pub window: SceneWindow,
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

/// One capture, resolved from the environment and the scene list.
#[derive(Clone, Debug)]
pub struct Run {
    pub scene: Scene,
    pub dir: PathBuf,
    pub size: (f32, f32),
    pub scale: f32,
    pub now: ZonedDateTime,
    pub look: Look,
}

/// Reads `MODUO_SCENE` and the rest of the run's environment; none when it is unset.
pub fn from_env() -> Option<Result<Run, String>> {
    let id = std::env::var("MODUO_SCENE")
        .ok()
        .filter(|s| !s.is_empty())?;
    let env = |k: &str| std::env::var(k).ok().filter(|s| !s.is_empty());
    Some(resolve(
        &id,
        env("MODUO_SNAPSHOT").map(PathBuf::from),
        env("MODUO_NOW"),
        env("MODUO_TZ"),
        env("MODUO_LOOK"),
        &scenes_path(),
    ))
}

/// The run for scene `id` (the environment's values passed in, for tests).
pub fn resolve(
    id: &str,
    dir: Option<PathBuf>,
    now: Option<String>,
    zone: Option<String>,
    look: Option<String>,
    scenes: &Path,
) -> Result<Run, String> {
    let dir = dir.ok_or("MODUO_SCENE needs MODUO_SNAPSHOT=<dir> for the picture")?;
    let file = load_scenes(scenes)?;
    let scene = file
        .scenes
        .iter()
        .find(|s| s.id == id)
        .cloned()
        .ok_or_else(|| format!("no parity scene {id:?}"))?;
    let now = frozen_now(
        &now.unwrap_or_else(|| file.now.clone()),
        &zone.unwrap_or_else(|| file.timezone.clone()),
    )?;
    // `bun run parity --sweep` captures every scene in each look of the list (MODUO_LOOK).
    let look_name = look.unwrap_or_else(|| scene.look.clone());
    let look = file
        .looks
        .get(&look_name)
        .cloned()
        .ok_or_else(|| format!("no look {look_name:?}"))?;
    let win = scene.window.unwrap_or(file.window);
    Ok(Run {
        size: (win.width, win.height),
        scale: file.window.scale.unwrap_or(2.0),
        scene,
        dir,
        now,
        look,
    })
}

thread_local! {
    static HOLD: Cell<bool> = const { Cell::new(false) };
}

/// A scene that starts with "hold": the Tasks views keep their first, empty snapshot, so the
/// picture is the loading state (the web player holds the Tasks reads the same way).
pub fn set_hold(on: bool) {
    HOLD.with(|h| h.set(on));
}

/// Whether the Tasks views must leave the store's data out (a loading scene).
pub fn holds() -> bool {
    HOLD.with(Cell::get)
}

/// The element a surface opens from, and whether it opens on the secondary button.
pub fn surface_target(surface: &str, task: Option<&str>) -> Result<(String, bool), String> {
    let row = |suffix: &str| {
        task.map(|id| format!("{}{suffix}", moduo_tasks_ui::row::row_id(id)))
            .ok_or_else(|| format!("{surface} needs a task"))
    };
    Ok(match surface {
        "row-menu" => (row("")?, true),
        "status-picker" => (row("-glyph")?, true),
        "date-picker" => (row("-date")?, false),
        "filter-menu" => ("filter-trigger".into(), false),
        "display-menu" => ("display-menu-trigger".into(), false),
        other => return Err(format!("no native recipe for the surface {other:?}")),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_scene_in_the_list_resolves() {
        let file = load_scenes(&scenes_path()).expect("the scene list reads");
        assert!(!file.scenes.is_empty());
        for s in &file.scenes {
            let run = resolve(&s.id, Some("/tmp".into()), None, None, None, &scenes_path())
                .unwrap_or_else(|e| panic!("{}: {e}", s.id));
            assert_eq!(run.scale, 2.0);
            assert!(run.size.0 >= 1024.0, "{}", s.id);
        }
        for name in file.looks.keys() {
            let id = &file.scenes[0].id;
            let run = resolve(
                id,
                Some("/tmp".into()),
                None,
                None,
                Some(name.clone()),
                &scenes_path(),
            );
            assert!(run.is_ok(), "look {name}");
        }
    }

    #[test]
    fn the_frozen_clock_reads_in_its_zone() {
        let at = frozen_now("2026-10-09T13:00:00Z", "Europe/Warsaw").unwrap();
        assert_eq!(at.hour(), 15);
        assert!(frozen_now("yesterday", "Europe/Warsaw").is_err());
        assert!(frozen_now("2026-10-09T13:00:00Z", "Mars/Olympus").is_err());
    }

    #[test]
    fn a_default_radius_is_the_apps_soft() {
        let look = Look {
            theme: "dark".into(),
            density: "compact".into(),
            radius: "default".into(),
            shade: None,
            accent: Some("blue".into()),
        };
        let p = look.prefs();
        assert_eq!(
            (p.radius.as_str(), p.shade.as_str(), p.accent.as_str()),
            ("soft", "black", "blue")
        );
    }

    #[test]
    fn surfaces_open_from_their_rows() {
        assert_eq!(
            surface_target("row-menu", Some("t1")).unwrap(),
            ("task-t1".into(), true)
        );
        assert_eq!(
            surface_target("date-picker", Some("t1")).unwrap(),
            ("task-t1-date".into(), false)
        );
        assert!(surface_target("status-picker", None).is_err());
        assert!(surface_target("nope", None).is_err());
    }

    #[test]
    fn hold_is_off_until_a_scene_holds() {
        assert!(!holds());
        set_hold(true);
        assert!(holds());
        set_hold(false);
    }
}
