//! The places inside Tasks (NT-54), as React's rail has them (`bucket-rail.tsx`): saved views under
//! the rail, Templates and Recently deleted in the centre, the view's ⋯ (Save as view…, Export view
//! as CSV) above it, and "Import tasks…". No new top-level route: each is a Tasks place or dialog.
//!
//! The traps this file exists for:
//!   - **`view:<id>` is a selection, not a place**: the centre shows `view_place(view)`
//!     (`TasksFrame::place`); only the rail highlight reads the selection. A view gone falls back
//!     to the Inbox once the server answered (`PlanState`).
//!   - **Templates and Recently deleted are read on demand**, never synced: read when the place
//!     opens and again after each change made there.
//!   - **Files go through the native panels**, never a blocking dialog, and are read and written
//!     off the main thread (the CSV with a UTF-8 byte-order mark, as the web app's Blob).

use std::path::PathBuf;
use std::rc::Rc;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

use futures::FutureExt as _;
use moduo_tasks_commands::{NewView, ViewDirection};
use moduo_tasks_core::display::{RowPreset, TasksViewPrefs};
use moduo_tasks_core::list_export::ListExportContext;
use moduo_tasks_core::trash::TasksTrash;
use moduo_tasks_core::views::{
    task_view_from_row, view_id_of, view_place, view_prefs_of, TaskView,
};
use moduo_tasks_store::store::{new_entry_id, Snapshot};
use moduo_tasks_store::templates::{Template, TemplateWithBody};
use moduo_tasks_ui::export_menu::{ExportIntent, ViewExportMenu};
use moduo_tasks_ui::import_dialog::{ImportIntent, TaskImportDialog};
use moduo_tasks_ui::saved_views::{SavedViews, ViewIntent};
use moduo_tasks_ui::template_editor::TemplateEditor;
use moduo_tasks_ui::templates_view::{TemplateIntent, TemplatesView};
use moduo_tasks_ui::trash_view::{RecentlyDeletedView, TrashIntent};
use moduo_ui::gpui::{
    div, prelude::*, AnyElement, AnyView, App, Context, Entity, Task, WeakEntity, Window,
};
use moduo_ui::primitives::{Button, ButtonVariant, ModalHandle};
use moduo_ui::space::sp;

use crate::tasks_frame::{CenterPane, RailPane, TasksFrame};
use crate::tasks_ops::Commands;

/// What a place asked the app for (every intent passes here; tests watch it with `on_intent`).
#[derive(Clone, Debug, PartialEq)]
pub enum PlaceIntent {
    View(ViewIntent),
    Template(TemplateIntent),
    Trash(TrashIntent),
    Import(ImportIntent),
    Export(ExportIntent),
}

type Watcher = Rc<dyn Fn(&PlaceIntent)>;

/// The places' state, held by the frame (so an import outlives its dialog).
pub struct Places {
    pub(crate) frame: WeakEntity<TasksFrame>,
    views: Entity<SavedViews>,
    shown_views: Vec<TaskView>,
    shown_place: Option<(String, TasksViewPrefs)>,
    pub(crate) templates: Entity<TemplatesView>,
    pub(crate) template_list: Vec<Template>,
    pub(crate) editor: Option<Entity<TemplateEditor>>,
    /// A template read or saved, for the editor at its next draw (it needs the window).
    pub(crate) editor_next: Option<TemplateWithBody>,
    pub(crate) dialog: Option<ModalHandle>,
    trash: Entity<RecentlyDeletedView>,
    /// The read-on-demand place last read ("templates" or "trash").
    asked: Option<String>,
    export: Entity<ViewExportMenu>,
    export_title: String,
    pub(crate) import: Option<Entity<TaskImportDialog>>,
    pub(crate) import_modal: Option<ModalHandle>,
    /// The run's reports to the dialog: held here, never by the dialog.
    pub(crate) import_run: Option<Task<()>>,
    pub(crate) import_stop: Option<Arc<AtomicBool>>,
    watcher: Option<Watcher>,
    /// The rail's selection last settled, each place's own Filter, and the Display a view covered.
    last_selection: String,
    kept_filters: std::collections::HashMap<String, Vec<serde_json::Value>>,
    before_view: Option<(String, moduo_tasks_core::display::TasksDisplay)>,
}

/// The saved views in a snapshot.
pub fn views_of(snap: &Snapshot) -> Vec<TaskView> {
    snap.views.iter().filter_map(task_view_from_row).collect()
}

/// The place a view's selection shows, or None for any other selection.
pub fn view_place_of(selection: &str, snap: &Snapshot) -> Option<String> {
    let id = view_id_of(Some(selection))?;
    views_of(snap)
        .iter()
        .find(|v| v.id == id && v.deleted_at.is_none())
        .map(view_place)
}

/// Who acts here: (user, workspace, edit rights).
pub(crate) fn who(frame: &WeakEntity<TasksFrame>, cx: &App) -> Option<(String, String, bool)> {
    let f = frame.upgrade()?;
    let f = f.read(cx);
    Some((f.user().into(), f.workspace().into(), f.can_edit()))
}

/// A command on the stores' thread (nothing without a running engine).
pub(crate) fn job(
    frame: &WeakEntity<TasksFrame>,
    cx: &App,
    f: impl FnOnce(Commands) -> futures::future::LocalBoxFuture<'static, ()> + Send + 'static,
) {
    let (Some((user, ws, can_edit)), Some(engine)) =
        (who(frame, cx), crate::tasks_engine::engine(cx))
    else {
        return;
    };
    engine.run(&user, &ws, can_edit, Box::new(f));
}

/// A command whose answer comes back.
pub(crate) fn ask<T: Send + 'static>(
    frame: &WeakEntity<TasksFrame>,
    cx: &App,
    f: impl FnOnce(Commands) -> futures::future::LocalBoxFuture<'static, T> + Send + 'static,
) -> tokio::sync::oneshot::Receiver<T> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    job(frame, cx, move |c| {
        async move {
            let _ = tx.send(f(c).await);
        }
        .boxed_local()
    });
    rx
}

pub fn mount_places(frame: WeakEntity<TasksFrame>, user: &str, cx: &mut App) -> Entity<Places> {
    let user = user.to_string();
    cx.new(|cx| {
        let me = cx.weak_entity();
        let say = |me: &WeakEntity<Places>| {
            let me = me.clone();
            move |intent: PlaceIntent, w: &mut Window, cx: &mut App| send(&me, intent, w, cx)
        };
        let s = say(&me);
        let views = cx.new(|_| {
            let mut v = SavedViews::new(Vec::new(), Some(user.clone()));
            v.on_intent(move |i, w, cx| s(PlaceIntent::View(i), w, cx));
            v
        });
        let s = say(&me);
        let templates = cx.new(|_| {
            let mut v = TemplatesView::new(Vec::new(), false, Some(user.clone()), true, false);
            v.on_intent(move |i, w, cx| s(PlaceIntent::Template(i), w, cx));
            v
        });
        let s = say(&me);
        let trash = cx.new(|_| {
            let mut v = RecentlyDeletedView::new(true);
            v.on_intent(move |i, w, cx| s(PlaceIntent::Trash(i), w, cx));
            v
        });
        let s = say(&me);
        let (f1, f2) = (frame.clone(), frame.clone());
        let export = cx.new(|_| {
            let mut m = ViewExportMenu::new(
                "Tasks",
                Rc::new(move |cx: &App| shown_tasks(&f1, cx)),
                Rc::new(move |cx: &App| export_names(&f2, cx)),
            )
            .save_as_view("Save as view…");
            m.on_intent(move |i, w, cx| s(PlaceIntent::Export(i), w, cx));
            m
        });
        Places {
            frame,
            views,
            shown_views: Vec::new(),
            shown_place: None,
            templates,
            template_list: Vec::new(),
            editor: None,
            editor_next: None,
            dialog: None,
            trash,
            asked: None,
            export,
            export_title: String::new(),
            import: None,
            import_modal: None,
            import_run: None,
            import_stop: None,
            watcher: None,
            last_selection: String::new(),
            kept_filters: Default::default(),
            before_view: None,
        }
    })
}

impl Places {
    /// Watch every intent as it reaches the app (tests).
    pub fn on_intent(&mut self, f: impl Fn(&PlaceIntent) + 'static) {
        self.watcher = Some(Rc::new(f));
    }

    pub fn saved_views(&self) -> &Entity<SavedViews> {
        &self.views
    }

    pub fn templates(&self) -> &Entity<TemplatesView> {
        &self.templates
    }

    pub fn trash(&self) -> &Entity<RecentlyDeletedView> {
        &self.trash
    }

    pub fn export(&self) -> &Entity<ViewExportMenu> {
        &self.export
    }

    pub fn import_dialog(&self) -> Option<Entity<TaskImportDialog>> {
        self.import.clone()
    }

    pub fn editor(&self) -> Option<Entity<TemplateEditor>> {
        self.editor.clone()
    }

    /// The Templates place's list, as read.
    pub fn set_templates(&mut self, list: Vec<Template>, cx: &mut Context<Self>) {
        self.template_list = list.clone();
        self.templates.update(cx, |v, cx| v.set_templates(list, cx));
    }

    /// Recently deleted, as read (None: not yet).
    pub fn set_trash(&mut self, trash: Option<TasksTrash>, cx: &mut Context<Self>) {
        let snap = self
            .frame
            .upgrade()
            .map(|f| f.read(cx).snapshot())
            .unwrap_or_default();
        let name = move |id: &str| {
            snap.buckets
                .iter()
                .find(|b| b.id == id)
                .map(|b| b.name.clone())
        };
        let now = moduo_ui::clock::now().timestamp();
        self.trash
            .update(cx, |v, cx| v.set_trash(trash.as_ref(), name, now, cx));
    }

    /// Read a read-on-demand place when it opens.
    fn read_on_demand(&mut self, place: &str, cx: &mut Context<Self>) {
        let wanted = matches!(place, "templates" | "trash").then(|| place.to_string());
        if wanted == self.asked {
            return;
        }
        self.asked = wanted;
        if place != "templates" {
            self.editor = None;
        }
        self.reread(cx);
    }

    /// Read the open read-on-demand place again.
    pub(crate) fn reread(&mut self, cx: &mut Context<Self>) {
        match self.asked.as_deref() {
            Some("templates") => crate::tasks_templates::read_list(self, cx),
            Some("trash") => {
                let rx = ask(&self.frame, cx, |c| {
                    async move { c.list_trash().await }.boxed_local()
                });
                cx.spawn(async move |me, cx| {
                    if let Ok(Some(t)) = rx.await {
                        me.update(cx, |p, cx| p.set_trash(Some(t), cx)).ok();
                    }
                })
                .detach();
            }
            _ => {}
        }
    }

    /// The selection moved (the frame's settle; never reads the frame): leaving a place keeps its
    /// Filter; leaving a view gives the place back its own Display and Filter.
    pub(crate) fn selection_changed(
        &mut self,
        selection: &str,
        place: &str,
        list: &Entity<moduo_tasks_ui::list::TaskList>,
        cx: &mut App,
    ) {
        if selection == self.last_selection {
            return;
        }
        let prev = std::mem::replace(&mut self.last_selection, selection.to_string());
        let was_view = prev.starts_with("view:");
        if !was_view && !prev.is_empty() {
            self.kept_filters.insert(prev, list.read(cx).filters_json());
        }
        if selection.starts_with("view:") {
            if !was_view {
                self.before_view = Some((place.to_string(), list.read(cx).display()));
            }
            return;
        }
        let covered = self.before_view.take();
        let filters = self
            .kept_filters
            .get(selection)
            .cloned()
            .unwrap_or_default();
        list.update(cx, |l, cx| {
            if let Some((p, d)) = covered {
                l.set_display(&p, d, cx);
            }
            l.set_filters_json(&filters, cx);
        });
    }

    /// The centre draws again (it watches the frame).
    pub(crate) fn redraw(&self, cx: &mut App) {
        if let Some(f) = self.frame.upgrade() {
            f.update(cx, |_, cx| cx.notify());
        }
    }

    /// Close the open template dialog.
    pub(crate) fn close_dialog(&mut self, window: &mut Window, cx: &mut App) {
        if let Some(h) = self.dialog.take() {
            h.close(window, cx);
        }
    }
}

/// An intent, to its command.
pub fn send(places: &WeakEntity<Places>, intent: PlaceIntent, window: &mut Window, cx: &mut App) {
    let Some(p) = places.upgrade() else { return };
    let (watcher, frame) = {
        let p = p.read(cx);
        (p.watcher.clone(), p.frame.clone())
    };
    if let Some(f) = watcher {
        f(&intent);
    }
    match intent {
        PlaceIntent::View(i) => run_view(&frame, i, cx),
        PlaceIntent::Template(i) => crate::tasks_templates::run(&p, i, window, cx),
        PlaceIntent::Trash(i) => run_trash(&p, i, cx),
        PlaceIntent::Import(i) => crate::tasks_import::run(&p, i, window, cx),
        PlaceIntent::Export(ExportIntent::Csv { file_name, csv }) => save_csv(file_name, csv, cx),
        PlaceIntent::Export(ExportIntent::TimeReport(project)) => {
            crate::tasks_time::open_project_report(&frame, &project, window, cx)
        }
        PlaceIntent::Export(ExportIntent::SaveAsView) => {
            let views = p.read(cx).views.clone();
            views.update(cx, |v, cx| v.start_naming(window, cx));
        }
    }
}

// ── Saved views ──────────────────────────────────────────────────────────────

/// A saved view's intent: Open and Reset act on the page; the rest are view ops.
pub fn run_view(frame: &WeakEntity<TasksFrame>, intent: ViewIntent, cx: &mut App) {
    match intent {
        ViewIntent::Open { selection } => open_view(frame, &selection, cx),
        ViewIntent::Reset { prefs } => apply_prefs(frame, &prefs, cx),
        ViewIntent::Create {
            name,
            place,
            filters,
            display,
        } => {
            let v = NewView {
                id: new_entry_id(),
                name,
                place,
                filters,
                display,
            };
            job(frame, cx, move |c| {
                async move {
                    c.create_view(v).await;
                }
                .boxed_local()
            });
        }
        ViewIntent::Update {
            id,
            filters,
            display,
        } => job(frame, cx, move |c| {
            async move {
                c.save_view_changes(&id, filters, display).await;
            }
            .boxed_local()
        }),
        ViewIntent::Rename { id, name } => job(frame, cx, move |c| {
            async move {
                c.rename_view(&id, &name).await;
            }
            .boxed_local()
        }),
        ViewIntent::Delete { id } => job(frame, cx, move |c| {
            async move {
                c.delete_view(&id).await;
            }
            .boxed_local()
        }),
        ViewIntent::Move { id, up } => {
            let direction = if up {
                ViewDirection::Up
            } else {
                ViewDirection::Down
            };
            job(frame, cx, move |c| {
                async move {
                    c.move_view(&id, direction).await;
                }
                .boxed_local()
            });
        }
    }
}

/// Open a view: its selection, then its Filter and Display on the page.
pub fn open_view(frame: &WeakEntity<TasksFrame>, selection: &str, cx: &mut App) {
    let Some(f) = frame.upgrade() else { return };
    f.update(cx, |f, cx| f.pick(selection, cx));
    let id = view_id_of(Some(selection));
    let view = views_of(&f.read(cx).snapshot())
        .into_iter()
        .find(|v| Some(&v.id) == id.as_ref());
    if let Some(v) = view {
        apply_prefs(frame, &view_prefs_of(&v, RowPreset::Standard), cx);
    }
}

fn apply_prefs(frame: &WeakEntity<TasksFrame>, prefs: &TasksViewPrefs, cx: &mut App) {
    let Some(f) = frame.upgrade() else { return };
    let (list, place) = {
        let f = f.read(cx);
        (f.list().clone(), f.place())
    };
    list.update(cx, |l, cx| {
        l.set_display(&place, prefs.display.clone(), cx);
        l.set_filters_json(&prefs.filters, cx);
    });
}

// ── Recently deleted ─────────────────────────────────────────────────────────

fn run_trash(places: &Entity<Places>, intent: TrashIntent, cx: &mut App) {
    let frame = places.read(cx).frame.clone();
    let rx = match intent {
        TrashIntent::Restore { kind, id, label } => ask(&frame, cx, move |c| {
            async move { c.restore_trash(kind, &id, Some(&label)).await }.boxed_local()
        }),
        // Asked first by the view's alert dialog; no Undo.
        TrashIntent::DeleteForever { kind, id } => ask(&frame, cx, move |c| {
            async move { c.purge_trash(kind, &id).await }.boxed_local()
        }),
    };
    let weak = places.downgrade();
    cx.spawn(async move |cx| {
        if rx.await.is_ok() {
            weak.update(cx, |p, cx| p.reread(cx)).ok();
        }
    })
    .detach();
}

// ── Export ───────────────────────────────────────────────────────────────────

/// The tasks the page shows, in its order.
fn shown_tasks(frame: &WeakEntity<TasksFrame>, cx: &App) -> Vec<moduo_contracts::model::Task> {
    let Some(f) = frame.upgrade() else {
        return Vec::new();
    };
    let f = f.read(cx);
    let snap = f.snapshot();
    f.list()
        .read(cx)
        .order()
        .iter()
        .filter_map(|id| snap.tasks.iter().find(|t| &t.id == id).cloned())
        .collect()
}

fn export_names(frame: &WeakEntity<TasksFrame>, cx: &App) -> ListExportContext<'static> {
    let snap = frame
        .upgrade()
        .map(|f| f.read(cx).snapshot())
        .unwrap_or_default();
    let (s1, s2) = (snap.clone(), snap);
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
        tz: jiff::tz::TimeZone::system(),
    }
}

/// The CSV as saved: a UTF-8 byte-order mark, then the text (as the web app's Blob).
pub fn csv_bytes(csv: &str) -> Vec<u8> {
    let mut out = vec![0xEF, 0xBB, 0xBF];
    out.extend_from_slice(csv.as_bytes());
    out
}

/// Save the CSV through the native save panel, written off the main thread.
pub(crate) fn save_csv(file_name: String, csv: String, cx: &mut App) {
    let dir = std::env::var_os("HOME")
        .map(|h| PathBuf::from(h).join("Downloads"))
        .unwrap_or_else(std::env::temp_dir);
    let rx = cx.prompt_for_new_path(&dir, Some(&file_name));
    cx.spawn(async move |cx| {
        let Ok(Ok(Some(path))) = rx.await else { return };
        let bytes = csv_bytes(&csv);
        let written = cx
            .background_executor()
            .spawn(async move { std::fs::write(&path, bytes) })
            .await;
        cx.update(|cx| {
            let toast = match written {
                Ok(()) => moduo_ui::primitives::Toast::new(format!("Exported {file_name}")),
                Err(e) => moduo_ui::primitives::Toast::new("Couldn’t save the file.")
                    .description(e.to_string())
                    .kind(moduo_ui::primitives::ToastKind::Error),
            };
            moduo_ui::primitives::toast(cx, toast);
        });
    })
    .detach();
}

/// The export's title: the place's name.
pub(crate) fn place_title(selection: &str, place: &str, snap: &Snapshot) -> String {
    if let Some(id) = view_id_of(Some(selection)) {
        if let Some(v) = views_of(snap).into_iter().find(|v| v.id == id) {
            return v.name;
        }
    }
    match place {
        "inbox" => "Inbox".into(),
        "all" => "All tasks".into(),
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

// ── The rail and the centre ──────────────────────────────────────────────────

/// Under the rail: the saved views, Templates, Recently deleted and "Import tasks…".
pub fn rail_extras(frame: &Entity<TasksFrame>, cx: &mut Context<RailPane>) -> AnyElement {
    let (places, snap, selection, list, can_edit) = {
        let f = frame.read(cx);
        (
            f.places().clone(),
            f.snapshot(),
            f.selection(),
            f.list().clone(),
            f.can_edit(),
        )
    };
    let prefs = {
        let l = list.read(cx);
        TasksViewPrefs {
            display: l.display(),
            filters: l.filters_json(),
        }
    };
    let views = views_of(&snap);
    places.update(cx, |p, cx| {
        if p.shown_views != views {
            p.shown_views = views.clone();
            p.views.update(cx, |v, cx| v.set_views(views, cx));
        }
        let now = Some((selection.clone(), prefs.clone()));
        if p.shown_place != now {
            p.shown_place = now;
            p.views
                .update(cx, |v, cx| v.set_place(selection, prefs, cx));
        }
    });
    let saved = places.read(cx).views.clone();
    let place_row = |id: &'static str, label: &'static str, place: &'static str| {
        let frame = frame.downgrade();
        Button::new(id, label)
            .variant(ButtonVariant::Ghost)
            .on_click(move |_, cx| {
                frame.update(cx, |f, cx| f.pick(place, cx)).ok();
            })
    };
    let mut out = div()
        .flex()
        .flex_col()
        .gap(sp(1.))
        .px(sp(2.))
        .py(sp(2.))
        .child(saved)
        .child(place_row("rail-templates", "Templates", "templates"))
        .child(place_row("rail-trash", "Recently deleted", "trash"));
    if can_edit {
        let p = places.downgrade();
        out = out.child(
            Button::new("rail-import", "Import tasks…")
                .variant(ButtonVariant::Ghost)
                .on_click(move |w, cx| {
                    if let Some(p) = p.upgrade() {
                        crate::tasks_import::open(&p, w, cx);
                    }
                }),
        );
    }
    out.into_any_element()
}

/// The centre, switched by place (NT-14), with the view's ⋯ above a List, Board or Timeline.
pub fn center(
    frame: &Entity<TasksFrame>,
    window: &mut Window,
    cx: &mut Context<CenterPane>,
) -> AnyElement {
    let (place, selection, places, list, snap, focus) = {
        let f = frame.read(cx);
        crate::perf::watch_first_rows(f.list(), window);
        (
            f.place(),
            f.selection(),
            f.places().clone(),
            f.list().clone(),
            f.snapshot(),
            f.focus().clone(),
        )
    };
    places.update(cx, |p, cx| p.read_on_demand(&place, cx));
    crate::tasks_welcome::show_pending(frame, window, cx);
    crate::tasks_open::refocus_list(frame, window, cx);
    let page = frame.read(cx).opener().page().cloned();
    let body = if let Some(page) = page {
        page.into_any_element()
    } else {
        match place.as_str() {
            // Focus brings its own content (NT-40).
            "today" => {
                focus.update(cx, |v, cx| v.set_snapshot(snap, cx));
                focus.into_any_element()
            }
            "templates" => crate::tasks_templates::body(&places, window, cx),
            "trash" => places.read(cx).trash.clone().into_any_element(),
            _ => {
                let title = place_title(&selection, &place, &snap);
                places.update(cx, |p, cx| {
                    if p.export_title != title {
                        p.export_title = title.clone();
                        p.export.update(cx, |m, cx| m.set_title(title, cx));
                    }
                    let project = crate::tasks_time::report_project(&frame.downgrade(), &place, cx);
                    p.export.update(cx, |m, cx| m.set_time_report(project, cx));
                });
                let export = places.read(cx).export.clone();
                let other = match crate::tasks_board::sync_board(frame, cx) {
                    Some(board) => Some(board.into_any_element()),
                    None => crate::tasks_timeline::sync_timeline(frame, cx)
                        .map(|t| t.into_any_element()),
                };
                // One view header for every layout (plan-view-header.tsx): the List draws it, and
                // the same one goes over the Board and the Timeline. The ⋯ sits after Display.
                list.update(cx, |l, _| l.set_header_more(Some(export.into())));
                let header = other
                    .is_some()
                    .then(|| list.update(cx, |l, cx| l.view_header(window, cx)));
                let view = other.unwrap_or_else(|| list.into_any_element());
                // React's centre padding: the text column starts --panel-inset in from the panel's
                // edge, and the title line --panel-title-top under it (--panel-pad plus half of
                // what a --row-h row has over the 28 px header line).
                let title_top = moduo_ui::theme::px(cx, moduo_ui::tokens::Token::PanelPad)
                    + (moduo_ui::theme::px(cx, moduo_ui::tokens::Token::RowH) - sp(7.)) / 2.;
                div()
                    .size_full()
                    .flex()
                    .flex_col()
                    .px(moduo_ui::theme::px(cx, moduo_ui::tokens::Token::PanelInset))
                    .pt(title_top)
                    .children(header)
                    .child(div().flex_1().min_h_0().child(view))
                    .into_any_element()
            }
        }
    };
    moduo_ui::findable(
        div()
            .id("tasks-center")
            .aria_label(format!("Place: {place}")),
    )
    .size_full()
    .flex()
    .flex_col()
    .children(crate::tasks_open::notice_bar(frame, cx))
    .child(div().flex_1().min_h_0().child(body))
    .into_any_element()
}

// ── The detail header ────────────────────────────────────────────────────────

/// The right pane: "Save as template…" over the open task's detail.
pub struct DetailHost {
    frame: Entity<TasksFrame>,
}

impl DetailHost {
    pub fn new(frame: Entity<TasksFrame>, cx: &mut Context<Self>) -> Self {
        cx.observe(&frame, |_, _, cx| cx.notify()).detach();
        Self { frame }
    }
}

impl Render for DetailHost {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let f = self.frame.read(cx);
        let detail = f.detail().clone();
        let places = f.places().downgrade();
        let task = f
            .cursor()
            .and_then(|id| f.snapshot().tasks.iter().find(|t| t.id == id).cloned());
        // The full page shows the details in the centre; the pane leaves them out (NT-55).
        if f.opener().page().is_some() {
            return div().size_full();
        }
        let agent = crate::tasks_open::agent_panel(f, cx);
        let can_edit = f.can_edit();
        let mut root = div().size_full().flex().flex_col();
        let time = match (&task, can_edit) {
            (Some(t), true) => Some(crate::tasks_time::detail_rows(&self.frame, t, cx)),
            _ => None,
        };
        if let (Some(t), true) = (task, can_edit) {
            root = root.child(
                div().flex().justify_end().px(sp(2.)).py(sp(1.)).child(
                    Button::new("detail-save-template", "Save as template…")
                        .variant(ButtonVariant::Ghost)
                        .on_click(move |w, cx| {
                            if let Some(p) = places.upgrade() {
                                crate::tasks_templates::open_save_as(&p, &t.id, &t.title, w, cx);
                            }
                        }),
                ),
            );
        }
        root.children(time)
            .children(agent)
            .child(div().flex_1().min_h_0().child(detail))
    }
}

/// The right pane's view for the shell.
pub fn detail_host(frame: &Entity<TasksFrame>, cx: &mut App) -> AnyView {
    let frame = frame.clone();
    cx.new(|cx| DetailHost::new(frame, cx)).into()
}
