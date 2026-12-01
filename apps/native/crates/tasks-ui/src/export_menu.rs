//! The view's ⋯ in the toolbar (`view-export-menu.tsx`, TV-D14): Save as view… (when offered),
//! then Export view as CSV, then a project's Time report (React keeps it in the project's menu). The export takes the tasks the view shows right now, in their order,
//! and hands the CSV to the owner as an intent.
//!
//! The trap: no file dialog here. The app saves the text through a non-blocking native save panel
//! (with a UTF-8 byte-order mark, as the web app's Blob has), so the UI thread never waits on it.

use std::rc::Rc;

use moduo_contracts::model::Task;
use moduo_tasks_core::list_export::{csv_file_name, tasks_as_csv, ListExportContext};
use moduo_ui::gpui::{prelude::*, App, Context, SharedString, Window};
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{DropdownMenu, IconButton, IconButtonSize, MenuItem, MenuModel};

/// What the menu asks its owner for.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ExportIntent {
    /// Save `csv` as `file_name` ("acme-rebrand.csv").
    Csv { file_name: String, csv: String },
    /// "Save as view…" was picked.
    SaveAsView,
    /// "Time report" was picked, on the project with this id.
    TimeReport(String),
}

pub type OnExportIntent = Rc<dyn Fn(ExportIntent, &mut Window, &mut App)>;
/// What the view shows, read when an item is picked.
pub type VisibleTasks = Rc<dyn Fn(&App) -> Vec<Task>>;
/// Names for the export, read when an item is picked.
pub type ExportNames = Rc<dyn Fn(&App) -> ListExportContext<'static>>;

pub struct ViewExportMenu {
    title: String,
    tasks: VisibleTasks,
    names: ExportNames,
    save_as_view: Option<String>,
    time_report: Option<String>,
    on_intent: Option<OnExportIntent>,
}

impl ViewExportMenu {
    pub fn new(title: impl Into<String>, tasks: VisibleTasks, names: ExportNames) -> Self {
        Self {
            title: title.into(),
            tasks,
            names,
            save_as_view: None,
            time_report: None,
            on_intent: None,
        }
    }

    /// Offer "Save as view…" (its label) first.
    pub fn save_as_view(mut self, label: impl Into<String>) -> Self {
        self.save_as_view = Some(label.into());
        self
    }

    pub fn set_title(&mut self, title: impl Into<String>, cx: &mut Context<Self>) {
        self.title = title.into();
        cx.notify();
    }

    /// Offer "Time report" for this project (its id), or not.
    pub fn set_time_report(&mut self, project: Option<String>, cx: &mut Context<Self>) {
        if self.time_report != project {
            self.time_report = project;
            cx.notify();
        }
    }

    pub fn on_intent(&mut self, f: impl Fn(ExportIntent, &mut Window, &mut App) + 'static) {
        self.on_intent = Some(Rc::new(f));
    }

    /// The CSV of what the view shows now.
    pub fn csv(&self, cx: &App) -> ExportIntent {
        let tasks = (self.tasks)(cx);
        let names = (self.names)(cx);
        ExportIntent::Csv {
            file_name: csv_file_name(&self.title),
            csv: tasks_as_csv(&tasks, &names),
        }
    }
}

impl Render for ViewExportMenu {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let me = cx.entity().downgrade();
        let save = self.save_as_view.clone();
        let report = self.time_report.clone();
        DropdownMenu::new(
            "view-export",
            IconButton::new("view-export-btn", IconName::Ellipsis, "More view options")
                .size(IconButtonSize::Sm),
            move |_, _| {
                let mut items = Vec::new();
                let say = |intent: fn(&ViewExportMenu, &App) -> ExportIntent| {
                    let me = me.clone();
                    move |w: &mut Window, cx: &mut App| {
                        let Some(v) = me.upgrade() else { return };
                        let (intent, f) = {
                            let v = v.read(cx);
                            (intent(v, cx), v.on_intent.clone())
                        };
                        if let Some(f) = f {
                            w.defer(cx, move |w, cx| f(intent, w, cx));
                        }
                    }
                };
                if let Some(label) = save.clone() {
                    items.push(
                        MenuItem::action("view-export-save", SharedString::from(label))
                            .on_select(say(|_, _| ExportIntent::SaveAsView)),
                    );
                    items.push(MenuItem::separator());
                }
                items.push(
                    MenuItem::action("view-export-csv", "Export view as CSV")
                        .on_select(say(|v, cx| v.csv(cx))),
                );
                if report.is_some() {
                    items.push(
                        MenuItem::action("view-time-report", "Time report").on_select(say(
                            |v, _| {
                                ExportIntent::TimeReport(v.time_report.clone().unwrap_or_default())
                            },
                        )),
                    );
                }
                MenuModel::new(items)
            },
        )
    }
}
