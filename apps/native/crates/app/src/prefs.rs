//! Preferences kept on this device (`appearance.ts`, `preferences.ts`): `appearance.json`,
//! `preferences.json` and `panels.json` in the data folder. A load never fails: a missing or
//! unreadable file reads as defaults (an unreadable one is moved aside), and one bad field falls
//! back alone. A save writes a temporary file and renames it over the real one, so a crash
//! mid-write leaves the last complete write; a change made on the UI thread saves through
//! `save_soon`, written off that thread within 300 ms (`prefs_writer`), and a load reads what waits
//! to be written. Cloud sync of the person's keys comes with Settings.

use std::marker::PhantomData;
use std::path::{Path, PathBuf};

use moduo_ui::tokens::Appearance;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::prefs_writer;

/// One JSON file of device state.
pub struct DeviceStore<T> {
    path: PathBuf,
    _t: PhantomData<T>,
}

impl<T: Serialize + DeserializeOwned + Default> DeviceStore<T> {
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            _t: PhantomData,
        }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    /// The saved value (or the one waiting to be written), or the defaults.
    pub fn load(&self) -> T {
        if let Some(bytes) = prefs_writer::pending(&self.path) {
            return serde_json::from_slice(&bytes).unwrap_or_default();
        }
        let Ok(text) = std::fs::read_to_string(&self.path) else {
            return T::default();
        };
        match serde_json::from_str(&text) {
            Ok(v) => v,
            Err(_) => {
                let _ = std::fs::rename(&self.path, self.path.with_extension("json.unreadable"));
                T::default()
            }
        }
    }

    /// Writes the whole value atomically, now, and waits for it.
    pub fn save(&self, value: &T) -> std::io::Result<()> {
        let bytes = serde_json::to_vec(value).map_err(std::io::Error::other)?;
        prefs_writer::write_now(&self.path, bytes)
    }

    /// Writes the whole value atomically off this thread, within `prefs_writer::DEBOUNCE` (a
    /// change on the UI thread; a quit or a sign-out flushes it).
    pub fn save_soon(&self, value: &T) {
        match serde_json::to_vec(value) {
            Ok(bytes) => prefs_writer::write_later(&self.path, bytes),
            Err(e) => tracing::warn!("{} not saved: {e}", self.path.display()),
        }
    }
}

/// Reads a field from a JSON object, keeping the default when it is missing or not one of `allowed`.
fn pick(map: &Map<String, Value>, key: &str, allowed: &[&str], default: &str) -> String {
    map.get(key)
        .and_then(Value::as_str)
        .filter(|v| allowed.contains(v))
        .unwrap_or(default)
        .to_string()
}

/// The look (`Appearance` in `appearance.ts`). Theme, shade, accent, radius and font follow the
/// person once Settings syncs them; density, text size and tabs stay on the device.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct AppearancePrefs {
    pub theme: String,
    pub shade: String,
    pub accent: String,
    pub density: String,
    pub radius: String,
    pub font: String,
    pub text_size: String,
    pub tabs: String,
}

const THEMES: &[&str] = &["dark", "light"];
const SHADES: &[&str] = &["black", "warm", "cool", "slate", "plum", "forest"];
const ACCENTS: &[&str] = &[
    "pink", "violet", "blue", "green", "amber", "red", "teal", "mono",
];
const DENSITIES: &[&str] = &["comfortable", "compact", "dense"];
const RADII: &[&str] = &["sharp", "soft", "round"];
const FONTS: &[&str] = &[
    "geist", "inter", "pilat", "cal", "fraunces", "serif", "mono",
];
const TEXT_SIZES: &[&str] = &["small", "normal", "large"];
const TABS: &[&str] = &["auto", "icons"];

impl Default for AppearancePrefs {
    fn default() -> Self {
        Self {
            theme: "dark".into(),
            shade: "black".into(),
            accent: "mono".into(),
            density: "comfortable".into(),
            radius: "soft".into(),
            font: "geist".into(),
            text_size: "normal".into(),
            tabs: "auto".into(),
        }
    }
}

impl<'de> Deserialize<'de> for AppearancePrefs {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let map = Map::deserialize(d)?;
        let def = Self::default();
        Ok(Self {
            theme: pick(&map, "theme", THEMES, &def.theme),
            shade: pick(&map, "shade", SHADES, &def.shade),
            accent: pick(&map, "accent", ACCENTS, &def.accent),
            density: pick(&map, "density", DENSITIES, &def.density),
            radius: pick(&map, "radius", RADII, &def.radius),
            font: pick(&map, "font", FONTS, &def.font),
            text_size: pick(&map, "text_size", TEXT_SIZES, &def.text_size),
            tabs: pick(&map, "tabs", TABS, &def.tabs),
        })
    }
}

impl AppearancePrefs {
    /// The token appearance these choices resolve to.
    pub fn to_appearance(&self) -> Appearance {
        Appearance::default()
            .with("theme", &self.theme)
            .with("shade", &self.shade)
            .with("accent", &self.accent)
            .with("density", &self.density)
            .with("radius", &self.radius)
            .with("font", &self.font)
    }
}

/// The few preferences ported so far (`preferences.ts`).
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Preferences {
    /// Reopen the workspace last selected, instead of the first.
    pub reopen_last_workspace: bool,
    /// system, reduced or full.
    pub motion: String,
    /// The module open when the app last closed.
    pub last_module: Option<String>,
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            reopen_last_workspace: true,
            motion: "system".into(),
            last_module: None,
        }
    }
}

impl<'de> Deserialize<'de> for Preferences {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let map = Map::deserialize(d)?;
        let def = Self::default();
        Ok(Self {
            reopen_last_workspace: map
                .get("reopen_last_workspace")
                .and_then(Value::as_bool)
                .unwrap_or(def.reopen_last_workspace),
            motion: pick(&map, "motion", &["system", "reduced", "full"], &def.motion),
            last_module: map
                .get("last_module")
                .and_then(Value::as_str)
                .filter(|m| m.len() <= 64)
                .map(str::to_string),
        })
    }
}

/// Where this device's files live, and what they held at start-up.
pub struct DeviceFiles {
    pub dir: PathBuf,
    pub appearance: AppearancePrefs,
    pub preferences: Preferences,
}

impl DeviceFiles {
    pub fn appearance_store(&self) -> DeviceStore<AppearancePrefs> {
        DeviceStore::new(self.dir.join("appearance.json"))
    }

    pub fn preferences_store(&self) -> DeviceStore<Preferences> {
        DeviceStore::new(self.dir.join("preferences.json"))
    }
}

impl DeviceFiles {
    /// Reads the device's files (missing or unreadable ones read as defaults).
    pub fn load(data_dir: &Path) -> Self {
        Self {
            dir: data_dir.to_path_buf(),
            appearance: DeviceStore::<AppearancePrefs>::new(data_dir.join("appearance.json"))
                .load(),
            preferences: DeviceStore::<Preferences>::new(data_dir.join("preferences.json")).load(),
        }
    }

    /// The token appearance the saved look and motion choice resolve to.
    pub fn resolved_appearance(&self) -> Appearance {
        let mut appearance = self.appearance.to_appearance();
        match self.preferences.motion.as_str() {
            "reduced" => appearance = appearance.prefers_reduced_motion(true),
            "full" => appearance = appearance.prefers_reduced_motion(false),
            _ => {}
        }
        appearance
    }
}

/// Reads the device's files and applies the appearance, before the first frame. Call on the UI
/// thread (the theme is a thread-local there).
pub fn init(data_dir: &Path) -> DeviceFiles {
    let files = DeviceFiles::load(data_dir);
    moduo_ui::theme::set_appearance(files.resolved_appearance());
    files
}
