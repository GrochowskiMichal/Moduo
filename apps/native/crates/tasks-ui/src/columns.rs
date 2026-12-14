//! Which columns a List shows, how wide each is and which drop first (`row-layout.ts`). The title
//! is the only flexible track: every other column is as wide as its widest value in view, the
//! same on every row, so the meta lines up; a column empty on every row collapses. The trap: a
//! width computed per row would make columns jump as rows scroll in, so widths come from every
//! row the view can show, once per list.

use std::sync::Arc;

use std::collections::HashSet;

use crate::words::row_time;
use moduo_contracts::model::Task;

/// The row properties Display can switch on and off, in column order.
pub const ROW_PROPERTIES: [&str; 4] = ["priority", "energy", "date", "assignee"];
/// Energy is off on rows until someone turns it on (tasks-v2 §6).
pub const DEFAULT_ROW_PROPERTIES: [&str; 3] = ["priority", "date", "assignee"];
/// Detailed's own columns (Display → Columns), in column order.
pub const DETAILED_COLUMNS: [&str; 6] =
    ["handle", "project", "status", "time", "waiting", "updated"];

/// Display → Rows.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum RowPreset {
    #[default]
    Standard,
    Detailed,
}

/// Which columns the rows of one view render.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub struct RowColumns {
    pub detailed: bool,
    pub priority: bool,
    pub energy: bool,
    /// Standard's one date.
    pub date: bool,
    pub assignee: bool,
    /// The Focus mark.
    pub queue: bool,
    /// Some row is in my queue and someone else's: its cell fits both marks.
    pub queue_wide: bool,
    pub handle: bool,
    pub project: bool,
    pub status: bool,
    pub due: bool,
    pub session: bool,
    pub time: bool,
    pub waiting: bool,
    pub assignee_name: bool,
    pub updated: bool,
    /// Detailed columns left out for room (the header's "+n").
    pub hidden: usize,
}

type IdTest = Box<dyn Fn(&str) -> bool>;
type TaskTest = Box<dyn Fn(&Task) -> bool>;

/// What a view knows when it picks its columns (`RowColumnsContext`).
pub struct RowColumnsContext {
    /// Display → "Show on rows".
    pub properties: Vec<String>,
    pub rows: RowPreset,
    /// Display → Columns; every one when none.
    pub detailed_columns: Option<Vec<String>>,
    /// A team workspace, outside My tasks.
    pub show_assignee: bool,
    pub can_edit: bool,
    pub is_queued: IdTest,
    pub is_claimed: IdTest,
    pub task_key: Option<String>,
    pub is_waiting: Option<IdTest>,
    pub has_when: Option<TaskTest>,
}

fn unfinished(t: &Task) -> bool {
    !t.category().is_closed()
}

/// The columns for a view, from every row it can render (`rowColumns`).
pub fn row_columns(tasks: &[Arc<Task>], ctx: &RowColumnsContext) -> RowColumns {
    let on: HashSet<&str> = ctx.properties.iter().map(String::as_str).collect();
    let any = |test: &dyn Fn(&Task) -> bool| tasks.iter().any(|t| test(t));
    let detailed = ctx.rows == RowPreset::Detailed;
    let col = |c: &str| {
        detailed
            && ctx
                .detailed_columns
                .as_ref()
                .is_none_or(|shown| shown.iter().any(|s| s == c))
    };
    let some = !tasks.is_empty();
    let assignee =
        on.contains("assignee") && ctx.show_assignee && any(&|t| t.assignee_id.is_some());
    RowColumns {
        detailed,
        priority: on.contains("priority") && any(&|t| t.priority.is_some()),
        energy: on.contains("energy") && any(&|t| t.energy_level.is_some()),
        date: !detailed
            && on.contains("date")
            && any(&|t| {
                t.scheduled_at.is_some()
                    || t.due_date.is_some()
                    || ctx.has_when.as_ref().is_some_and(|f| f(t))
            }),
        assignee,
        queue: any(&|t| {
            unfinished(t) && (ctx.can_edit || (ctx.is_queued)(&t.id) || (ctx.is_claimed)(&t.id))
        }),
        queue_wide: any(&|t| unfinished(t) && (ctx.is_queued)(&t.id) && (ctx.is_claimed)(&t.id)),
        handle: col("handle")
            && ctx.task_key.as_deref().is_some_and(|k| !k.is_empty())
            && any(&|t| t.number.is_some()),
        project: col("project") && some,
        status: col("status") && some,
        due: detailed && on.contains("date") && any(&|t| t.due_date.is_some()),
        session: detailed && on.contains("date") && any(&|t| t.scheduled_at.is_some()),
        time: col("time") && any(&|t| row_time(t).is_some()),
        waiting: col("waiting") && ctx.is_waiting.as_ref().is_some_and(|w| any(&|t| w(&t.id))),
        assignee_name: detailed && assignee,
        updated: col("updated") && some,
        hidden: 0,
    }
}

/// The columns whose width follows their values.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SizedColumn {
    Handle,
    Project,
    Status,
    Date,
    Due,
    Session,
    Time,
    Waiting,
    Assignee,
    Updated,
}

impl SizedColumn {
    pub const ALL: [SizedColumn; 10] = [
        Self::Handle,
        Self::Project,
        Self::Status,
        Self::Date,
        Self::Due,
        Self::Session,
        Self::Time,
        Self::Waiting,
        Self::Assignee,
        Self::Updated,
    ];

    /// Detailed's header label (also the narrowest the column gets); Standard's date has none.
    pub fn label(self) -> &'static str {
        match self {
            Self::Handle => "ID",
            Self::Project => "Project",
            Self::Status => "Status",
            Self::Date => "",
            Self::Due => "Due",
            Self::Session => "Next session",
            Self::Time => "Time",
            Self::Waiting => "Waiting on",
            Self::Assignee => "Assignee",
            Self::Updated => "Updated",
        }
    }

    /// Room beside the words, in `ch`: an icon and its gap.
    fn extra(self) -> usize {
        match self {
            Self::Status | Self::Date | Self::Session => 3,
            Self::Assignee => 4,
            _ => 1,
        }
    }

    /// Past this a value wraps in its cell.
    fn max(self) -> usize {
        match self {
            Self::Project => 32,
            Self::Waiting => 24,
            Self::Assignee => 18,
            _ => usize::MAX,
        }
    }
}

/// The words each sized cell says on one row.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct RowTexts {
    pub handle: Option<String>,
    pub project: Option<String>,
    pub status: Option<String>,
    pub date: Option<String>,
    pub due: Option<String>,
    pub session: Option<String>,
    pub time: Option<String>,
    pub waiting: Option<String>,
    pub assignee: Option<String>,
    pub updated: Option<String>,
}

impl RowTexts {
    fn get(&self, c: SizedColumn) -> Option<&str> {
        match c {
            SizedColumn::Handle => &self.handle,
            SizedColumn::Project => &self.project,
            SizedColumn::Status => &self.status,
            SizedColumn::Date => &self.date,
            SizedColumn::Due => &self.due,
            SizedColumn::Session => &self.session,
            SizedColumn::Time => &self.time,
            SizedColumn::Waiting => &self.waiting,
            SizedColumn::Assignee => &self.assignee,
            SizedColumn::Updated => &self.updated,
        }
        .as_deref()
    }
}

/// Each sized column's width in `ch` of the cells' face.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ColumnWidths {
    pub handle: usize,
    pub project: usize,
    pub status: usize,
    pub date: usize,
    pub due: usize,
    pub session: usize,
    pub time: usize,
    pub waiting: usize,
    pub assignee: usize,
    pub updated: usize,
}

impl ColumnWidths {
    pub fn get(&self, c: SizedColumn) -> usize {
        *self.slot(c)
    }

    fn slot(&self, c: SizedColumn) -> &usize {
        match c {
            SizedColumn::Handle => &self.handle,
            SizedColumn::Project => &self.project,
            SizedColumn::Status => &self.status,
            SizedColumn::Date => &self.date,
            SizedColumn::Due => &self.due,
            SizedColumn::Session => &self.session,
            SizedColumn::Time => &self.time,
            SizedColumn::Waiting => &self.waiting,
            SizedColumn::Assignee => &self.assignee,
            SizedColumn::Updated => &self.updated,
        }
    }

    fn set(&mut self, c: SizedColumn, v: usize) {
        let slot = match c {
            SizedColumn::Handle => &mut self.handle,
            SizedColumn::Project => &mut self.project,
            SizedColumn::Status => &mut self.status,
            SizedColumn::Date => &mut self.date,
            SizedColumn::Due => &mut self.due,
            SizedColumn::Session => &mut self.session,
            SizedColumn::Time => &mut self.time,
            SizedColumn::Waiting => &mut self.waiting,
            SizedColumn::Assignee => &mut self.assignee,
            SizedColumn::Updated => &mut self.updated,
        };
        *slot = v;
    }
}

/// Widest value plus its icon, never narrower than the header label (with `headers`), capped
/// (`columnWidths`). Lengths count characters, as the web's `ch` does.
pub fn column_widths(rows: &[RowTexts], headers: bool) -> ColumnWidths {
    let mut out = ColumnWidths::default();
    for c in SizedColumn::ALL {
        let widest = rows
            .iter()
            .filter_map(|r| r.get(c))
            .map(|t| t.chars().count())
            .max()
            .unwrap_or(0);
        let label = if headers {
            c.label().chars().count()
        } else {
            0
        };
        let words = (widest + if widest > 0 { c.extra() } else { 0 }).max(label);
        out.set(c, words.min(c.max()));
    }
    out
}

/// Detailed's columns, in the order they drop as the centre narrows (research §1).
const DROP_ORDER: [Drop; 8] = [
    Drop::Updated,
    Drop::Time,
    Drop::Session,
    Drop::Waiting,
    Drop::Status,
    Drop::Project,
    Drop::AssigneeName,
    Drop::Handle,
];

#[derive(Clone, Copy)]
enum Drop {
    Updated,
    Time,
    Session,
    Waiting,
    Status,
    Project,
    AssigneeName,
    Handle,
}

impl Drop {
    fn flag(self, c: &mut RowColumns) -> &mut bool {
        match self {
            Drop::Updated => &mut c.updated,
            Drop::Time => &mut c.time,
            Drop::Session => &mut c.session,
            Drop::Waiting => &mut c.waiting,
            Drop::Status => &mut c.status,
            Drop::Project => &mut c.project,
            Drop::AssigneeName => &mut c.assignee_name,
            Drop::Handle => &mut c.handle,
        }
    }
}

/// About one `ch` of the cells' face in px, before the list measures it.
pub const DEFAULT_CH_PX: f32 = 7.;
// The web's layout constants (row-layout.ts), in px: the fit arithmetic, not a drawn value.
const GAP_PX: f32 = 12.;
const ICON_PX: f32 = 16.;
const TITLE_MIN_DETAILED_PX: f32 = 200.;
const ROW_FIXED_PX: f32 = 16. + GAP_PX + 20.;

fn used(c: &RowColumns, w: &ColumnWidths, ch: f32) -> f32 {
    let sized = |on: bool, col: SizedColumn| {
        if on {
            w.get(col) as f32 * ch + GAP_PX
        } else {
            0.
        }
    };
    let icon = |on: bool| if on { ICON_PX + GAP_PX } else { 0. };
    let queue = if !c.queue {
        0.
    } else if c.queue_wide {
        ICON_PX * 2. + 4. + GAP_PX
    } else {
        ICON_PX + GAP_PX
    };
    let assignee = if c.assignee && !c.assignee_name {
        ICON_PX + 4. + GAP_PX
    } else {
        0.
    };
    ROW_FIXED_PX
        + TITLE_MIN_DETAILED_PX
        + icon(c.priority)
        + icon(c.energy)
        + queue
        + assignee
        + sized(c.assignee_name, SizedColumn::Assignee)
        + sized(c.date, SizedColumn::Date)
        + sized(c.handle, SizedColumn::Handle)
        + sized(c.project, SizedColumn::Project)
        + sized(c.status, SizedColumn::Status)
        + sized(c.due, SizedColumn::Due)
        + sized(c.session, SizedColumn::Session)
        + sized(c.time, SizedColumn::Time)
        + sized(c.waiting, SizedColumn::Waiting)
        + sized(c.updated, SizedColumn::Updated)
}

/// The columns that fit `width` px: Detailed drops whole columns in order until the title keeps
/// its least room; Standard drops nothing, its title gives way (`fitColumns`).
pub fn fit_columns(
    cols: RowColumns,
    widths: &ColumnWidths,
    width: f32,
    preset: RowPreset,
    ch_px: f32,
) -> RowColumns {
    if preset != RowPreset::Detailed || !width.is_finite() || width <= 0. {
        return cols;
    }
    let mut next = cols;
    let mut hidden = 0;
    for col in DROP_ORDER {
        if used(&next, widths, ch_px) <= width {
            break;
        }
        let flag = col.flag(&mut next);
        if !*flag {
            continue;
        }
        *flag = false;
        hidden += 1;
    }
    if hidden == 0 {
        cols
    } else {
        RowColumns { hidden, ..next }
    }
}
