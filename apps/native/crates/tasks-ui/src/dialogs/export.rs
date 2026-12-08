//! The view's ⋯ in the toolbar (`view-export-menu.tsx`, TV-D14; old `export_menu.rs` and the
//! app's `tasks_places.rs` export parts): Save as view…, then Export view as CSV, then a project's
//! Time report. The export takes the tasks the view shows when the item is picked, in their order,
//! and hands the CSV to the app as an intent.
//!
//! The trap: no file dialog here. The app saves the text through a non-blocking native save panel
//! (with a UTF-8 byte-order mark, as the web app's Blob has), so the UI thread never waits on it.

use std::sync::Arc;

use moduo_contracts::model::Task;
use moduo_tasks_core::list_export::{csv_file_name, tasks_as_csv, ListExportContext};
use moduo_tasks_core::views::view_id_of;
use moduo_tasks_store::store::Snapshot;
use moduo_ui::primitives::{
    DropdownMenu, IconButton, IconButtonSize, MenuModel, MenuState, Overlays,
};
use moduo_ui::rune::El;
use moduo_ui::IconName;

use crate::choices::{Choice, Choices};
use crate::host::TasksHost;
use crate::intent::{ExportIntent, TasksIntent};
use crate::rail::menu_model::menu_model;
use crate::ui::{views_of, Ctx, Out, Surface, TasksUi, UiRequest};

/// The export menu's state: what it is titled and whether it offers a Time report.
#[derive(Clone, Debug, Default)]
pub struct ExportState {
    /// The place's name (the CSV's file name).
    pub title: String,
    /// The project whose Time report the menu offers, when the place is one.
    pub time_report: Option<String>,
    /// The ⋯ menu's open state.
    pub menu: MenuState,
}

impl Surface for ExportState {
    fn stale(&self, ctx: &Ctx) -> bool {
        let (title, report) = Self::read(ctx);
        title != self.title || report != self.time_report
    }

    fn sync(&mut self, ctx: &Ctx, _out: &mut Out) {
        self.title = place_title(&ctx.selection, &ctx.place, &ctx.snapshot);
        self.time_report = ctx
            .snapshot
            .buckets
            .iter()
            .any(|b| b.id == *ctx.place && !b.is_system)
            .then(|| (*ctx.place).clone());
    }
}

impl ExportState {
    /// The title and the Time report's project, as the place reads now.
    fn read(ctx: &Ctx) -> (String, Option<String>) {
        (
            place_title(&ctx.selection, &ctx.place, &ctx.snapshot),
            ctx.snapshot
                .buckets
                .iter()
                .any(|b| b.id == *ctx.place && !b.is_system)
                .then(|| (*ctx.place).clone()),
        )
    }
}

/// The export's title: the open view's name, else the place's.
pub fn place_title(selection: &str, place: &str, snap: &Snapshot) -> String {
    if let Some(id) = view_id_of(Some(selection)) {
        if let Some(v) = views_of(snap).into_iter().find(|v| v.id == id) {
            return v.name;
        }
    }
    match place {
        "inbox" => "Inbox".into(),
        "all" => "All".into(),
        "mine" => "My tasks".into(),
        "upcoming" => "Upcoming".into(),
        _ => snap
            .buckets
            .iter()
            .chain(snap.archived_buckets.iter())
            .find(|b| b.id == place)
            .map_or_else(|| "Tasks".into(), |b| b.name.clone()),
    }
}

/// The names the CSV writes (projects, "You" or "A member", the clock's zone).
pub fn export_names(ctx: &Ctx) -> ListExportContext<'static> {
    let (s1, s2): (Arc<Snapshot>, Arc<Snapshot>) =
        ((*ctx.snapshot).clone(), (*ctx.snapshot).clone());
    ListExportContext {
        project_name: Box::new(move |id| {
            s1.buckets
                .iter()
                .chain(s1.archived_buckets.iter())
                .find(|b| b.id == id)
                .map_or_else(|| "Private project".into(), |b| b.name.clone())
        }),
        assignee_name: Box::new(move |id| {
            id.map(|id| {
                if id == s2.user_id {
                    "You".to_string()
                } else {
                    "A member".to_string()
                }
            })
        }),
        status_name: None,
        handle_of: None,
        tz: ctx.clock.now.time_zone().clone(),
    }
}

/// The CSV of these tasks, as the menu sends it.
pub fn csv_intent(title: &str, tasks: &[Arc<Task>], names: &ListExportContext<'_>) -> ExportIntent {
    ExportIntent::Csv {
        file_name: csv_file_name(title),
        csv: tasks_as_csv(tasks, names),
    }
}

/// The tasks the page shows, in its order.
pub fn shown_tasks(t: &TasksUi) -> Vec<Arc<Task>> {
    let snap = &t.ctx.snapshot;
    t.list
        .order()
        .iter()
        .filter_map(|id| snap.tasks.iter().find(|x| &x.id == id).cloned())
        .collect()
}

/// The menu: Save as view… (opens the name field under the rail's views), Export view as CSV,
/// and a project's Time report.
pub fn export_choices(t: &TasksUi) -> Choices {
    let mut items = vec![
        Choice::action("view-export-save", "Save as view…")
            .after_close()
            .ui(|t| t.views.start_naming(&t.ctx, &mut t.out)),
        Choice::separator(),
        Choice::action("view-export-csv", "Export view as CSV").ui(|t| {
            let intent = csv_intent(
                &t.dialogs.export.title,
                &shown_tasks(t),
                &export_names(&t.ctx),
            );
            t.out.push(TasksIntent::Export(intent));
        }),
    ];
    if let Some(project) = t.dialogs.export.time_report.clone() {
        items.push(
            Choice::action("view-time-report", "Time report")
                .ui(move |t| t.out.request(UiRequest::TimeReport(project.clone()))),
        );
    }
    Choices::new(items)
}

/// The export menu's open state, found again in handlers.
pub fn export_menu<S: TasksHost>(s: &mut S) -> &mut MenuState {
    &mut s.tasks().dialogs.export.menu
}

/// The ⋯ button (`view-export-btn`, "More view options") and its dropdown (`view-export`,
/// [`export_choices`]); returns the trigger, the open menu goes into `ov`.
pub fn export_menu_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    let trigger = IconButton::new(IconName::Ellipsis, "More view options")
        .key("view-export-btn")
        .size(IconButtonSize::Sm)
        .build();
    let model = if t.dialogs.export.menu.is_open() {
        menu_model::<S>(&export_choices(t))
    } else {
        MenuModel::default()
    };
    DropdownMenu::new(
        "view-export",
        trigger,
        model,
        &t.dialogs.export.menu,
        export_menu::<S>,
    )
    .build(ov)
}
