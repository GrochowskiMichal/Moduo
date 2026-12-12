//! Time & region (`time-region.ts`): the week start, the clock and the date order every date
//! reads with. One setting for the whole app; changing it redraws every window.

use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::OnceLock;

use std::cell::Cell;

/// How a typed numeric date is read.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum DateOrder {
    #[default]
    Mdy,
    Dmy,
    Ymd,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct TimeRegion {
    /// 0 = Sunday … 6 = Saturday.
    pub week_start: u8,
    pub hour12: bool,
    pub date_order: DateOrder,
}

impl Default for TimeRegion {
    /// Until the person's saved region arrives: the device's week start (Monday when unknown),
    /// the device's clock, month first.
    fn default() -> Self {
        Self {
            week_start: device_week_start(),
            hour12: device_hour12(),
            date_order: DateOrder::Mdy,
        }
    }
}

thread_local! {
    static REGION: Cell<Option<TimeRegion>> = const { Cell::new(None) };
}

/// The app's time & region (the person's saved one, else the device's).
pub fn time_region() -> TimeRegion {
    REGION.with(Cell::get).unwrap_or_default()
}

/// Sets it for the whole app: the next view pass reads every date with it.
pub fn set_time_region(region: TimeRegion) {
    HOUR12.store(if region.hour12 { 2 } else { 1 }, Ordering::Relaxed);
    REGION.with(|r| r.set(Some(region)));
}

/// The clock the app's region reads on, for code that holds no `App` (a view's `Clock`):
/// 0 = not set yet (the device's), 1 = 24-hour, 2 = 12-hour.
static HOUR12: AtomicU8 = AtomicU8::new(0);

/// Whether times read on a 12-hour clock now (the last `set_time_region`, else the device's).
pub fn hour12() -> bool {
    match HOUR12.load(Ordering::Relaxed) {
        0 => device_hour12(),
        n => n == 2,
    }
}

/// The saved hour cycle (`user_preferences.hour_cycle`: "h12", "h23") over the device's
/// (`resolveTimeRegion`).
pub fn resolve_hour12(saved: Option<&str>, device: bool) -> bool {
    match saved {
        Some(c) if !c.is_empty() => c == "h12",
        _ => device,
    }
}

/// Regions whose clock is 12-hour (CLDR's preferred hour cycle, as `Intl` resolves it).
const HOUR12_REGIONS: &[&str] = &[
    "US", "CA", "AU", "NZ", "IN", "PH", "PK", "BD", "EG", "SA", "AE", "JO", "KW", "QA", "OM", "BH",
    "IQ", "SY", "LY", "SD", "YE", "MY", "CO", "VE", "SV", "HN", "NI", "PR", "GU", "KR", "TW", "MX",
];

/// Whether a locale ("en_US", "en-GB", "en_US@rg=plzzzz") reads on a 12-hour clock
/// (`deviceHour12`). A macOS region override (`@rg=pl…`) wins over the language's region.
pub fn hour12_for_locale(locale: &str) -> bool {
    let (base, ext) = locale.split_once('@').unwrap_or((locale, ""));
    let base = base.split('.').next().unwrap_or(base);
    let over = ext
        .split(';')
        .find_map(|kv| kv.strip_prefix("rg="))
        .filter(|r| r.len() >= 2)
        .map(|r| r[..2].to_ascii_uppercase());
    let mut parts = base.split(['_', '-']);
    let lang = parts.next().unwrap_or("").to_ascii_lowercase();
    let region = over.or_else(|| {
        parts
            .find(|p| p.len() == 2 && p.chars().all(|c| c.is_ascii_alphabetic()))
            .map(|p| p.to_ascii_uppercase())
    });
    match region {
        Some(r) => HOUR12_REGIONS.contains(&r.as_str()),
        None => matches!(lang.as_str(), "en" | "ko" | "ar"),
    }
}

/// Regions whose week starts on Sunday or Saturday (CLDR's `firstDay`, as `Intl`'s week info
/// resolves it); every other one starts on Monday.
const SUNDAY_REGIONS: &[&str] = &[
    "AG", "AS", "BD", "BR", "BS", "BT", "BW", "BZ", "CA", "CO", "DM", "DO", "ET", "GT", "GU", "HK",
    "HN", "ID", "IL", "IN", "JM", "JP", "KE", "KH", "KR", "LA", "MH", "MM", "MO", "MT", "MX", "MZ",
    "NI", "NP", "PA", "PE", "PH", "PK", "PR", "PT", "PY", "SA", "SG", "SV", "TH", "TT", "TW", "UM",
    "US", "VE", "VI", "WS", "YE", "ZA", "ZW",
];
const SATURDAY_REGIONS: &[&str] = &[
    "AE", "AF", "BH", "DJ", "DZ", "EG", "IQ", "IR", "JO", "KW", "LY", "OM", "QA", "SD", "SY",
];

/// A locale's first day of the week, 0 = Sunday (`deviceWeekStart`); Monday when it names no
/// region.
pub fn week_start_for_locale(locale: &str) -> u8 {
    let base = locale.split(['@', '.']).next().unwrap_or(locale);
    let region = base
        .split(['_', '-'])
        .skip(1)
        .find(|p| p.len() == 2 && p.chars().all(|c| c.is_ascii_alphabetic()))
        .map(|p| p.to_ascii_uppercase());
    match region.as_deref() {
        Some(r) if SUNDAY_REGIONS.contains(&r) => 0,
        Some(r) if SATURDAY_REGIONS.contains(&r) => 6,
        _ => 1,
    }
}

/// The device's week start: the pinned locale's (a parity capture's "en-US"), else Monday.
fn device_week_start() -> u8 {
    DEVICE_LOCALE.get().map_or(1, |l| week_start_for_locale(l))
}

static DEVICE_LOCALE: OnceLock<String> = OnceLock::new();

/// Reads every device clock as this locale's (a parity capture pins the web's "en-US"). First
/// call wins; call it before anything reads the region.
pub fn pin_device_locale(locale: &str) {
    let _ = DEVICE_LOCALE.set(locale.to_string());
}

/// Whether the device's clock is 12-hour: macOS's own 24/12-hour switch, else its locale (or
/// `LC_ALL`, `LC_TIME`, `LANG` elsewhere).
pub fn device_hour12() -> bool {
    static DEVICE: OnceLock<bool> = OnceLock::new();
    if let Some(l) = DEVICE_LOCALE.get() {
        return hour12_for_locale(l);
    }
    *DEVICE.get_or_init(|| {
        #[cfg(target_os = "macos")]
        {
            let read = |key: &str| {
                std::process::Command::new("defaults")
                    .args(["read", "-g", key])
                    .output()
                    .ok()
                    .filter(|o| o.status.success())
                    .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
            };
            if read("AppleICUForce24HourTime").as_deref() == Some("1") {
                return false;
            }
            if read("AppleICUForce12HourTime").as_deref() == Some("1") {
                return true;
            }
            if let Some(l) = read("AppleLocale") {
                return hour12_for_locale(&l);
            }
        }
        ["LC_ALL", "LC_TIME", "LANG"]
            .iter()
            .find_map(|k| std::env::var(k).ok().filter(|v| !v.is_empty()))
            .map(|l| hour12_for_locale(&l))
            .unwrap_or(false)
    })
}
