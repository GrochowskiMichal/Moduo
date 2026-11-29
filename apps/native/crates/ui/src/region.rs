//! Time & region (`time-region.ts`): the week start, the clock and the date order every date
//! reads with. One setting for the whole app; changing it redraws every window.

use gpui_kit::{App, Global};

/// How a typed numeric date is read.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum DateOrder {
    #[default]
    Mdy,
    Dmy,
    Ymd,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TimeRegion {
    /// 0 = Sunday … 6 = Saturday.
    pub week_start: u8,
    pub hour12: bool,
    pub date_order: DateOrder,
}

impl Default for TimeRegion {
    /// Until the person's saved region arrives: Monday, a 24-hour clock, month first.
    fn default() -> Self {
        Self {
            week_start: 1,
            hour12: false,
            date_order: DateOrder::Mdy,
        }
    }
}

impl Global for TimeRegion {}

pub fn time_region(cx: &App) -> TimeRegion {
    cx.try_global::<TimeRegion>().copied().unwrap_or_default()
}

pub fn set_time_region(cx: &mut App, region: TimeRegion) {
    cx.set_global(region);
    cx.refresh_windows();
}
