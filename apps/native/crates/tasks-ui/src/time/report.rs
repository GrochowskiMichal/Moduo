//! The time report (`time-report-sheet.tsx`; old `time_view.rs` `TimeReportView`, app
//! `tasks_time.rs` `open_report`, `read_report`): a project's tracked time for a period, grouped by
//! task or by day, rounded to 15 minutes when asked, exported as CSV. React's side sheet,
//! `sm:max-w-2xl` wide (`--sheet-w-lg`).
//!
//! The trap: **the rows are read on demand**: opening the sheet and picking a period push
//! `TimeIntent::Period`; the app reads the open report's project (`ReportState::project_id`) for
//! that period and answers with `Reply::TimeReport`.

use std::collections::HashMap;

use moduo_contracts::rows::TimeReportRow;
use moduo_tasks_core::time_report::{
    range_label, report_csv, report_range, shape_time_report, ReportGroupBy, ReportPeriod,
    ShapedReport,
};

use crate::words::{format_duration, Clock};

/// The sheet's words.
pub const TITLE: &str = "Time report";
pub const NO_TIME: &str = "No tracked time";
pub const FAILED: &str = "Couldn't load the report";
pub const ROUND: &str = "Round to 15 min";
/// The CSV's file name.
pub const CSV_FILE: &str = "time-report.csv";

/// The open report (the old `TimeReportView` entity and the app's `report_scope`).
#[derive(Clone, Debug)]
pub struct ReportState {
    /// The project it reports on.
    pub project_id: String,
    pub project_name: String,
    /// The period's days ("Oct 1 – Oct 31").
    pub range: String,
    pub rows: Vec<TimeReportRow>,
    /// The last read failed: said in place of the lines.
    pub failed: bool,
    /// Members' names by id (a teammate's line says who, never an id).
    pub names: HashMap<String, String>,
    pub group: ReportGroupBy,
    pub round: bool,
    pub period: ReportPeriod,
}

/// "Oct 1 – Oct 31": a period's days on the clock.
pub fn period_range(period: ReportPeriod, clock: &Clock) -> String {
    let range = report_range(period, &clock.now, 1, None, None);
    range_label(&range, &clock.now)
}

impl ReportState {
    /// The project's report for a period (React opens on this month), not read yet.
    pub fn new(project_id: &str, project_name: &str, period: ReportPeriod, clock: &Clock) -> Self {
        Self {
            project_id: project_id.into(),
            project_name: project_name.into(),
            range: period_range(period, clock),
            rows: Vec::new(),
            failed: false,
            names: HashMap::new(),
            group: ReportGroupBy::Task,
            round: false,
            period,
        }
    }

    /// The header's "<project> · <days>".
    pub fn description(&self) -> String {
        format!("{} · {}", self.project_name, self.range)
    }

    /// The lines, grouped and rounded as chosen; a former member's line says so.
    pub fn shaped(&self) -> ShapedReport {
        let names = &self.names;
        shape_time_report(&self.rows, self.group, self.round, &|id: &str| {
            names
                .get(id)
                .cloned()
                .unwrap_or_else(|| "Former member".to_string())
        })
    }

    /// The total as a length ("1h 20m").
    pub fn total(&self) -> String {
        format_duration(self.shaped().total_seconds / 60)
    }

    /// The footer's "Total 1h 20m".
    pub fn footer_total(&self) -> String {
        format!("Total {}", self.total())
    }

    /// What Export CSV saves.
    pub fn csv(&self) -> String {
        report_csv(&self.shaped(), self.group)
    }

    /// Export PDF is on only with lines.
    pub fn has_lines(&self) -> bool {
        !self.shaped().sections.is_empty()
    }

    /// The group's segment value ("task", "day").
    pub fn group_value(&self) -> &'static str {
        match self.group {
            ReportGroupBy::Task => "task",
            ReportGroupBy::Day => "day",
        }
    }
}
