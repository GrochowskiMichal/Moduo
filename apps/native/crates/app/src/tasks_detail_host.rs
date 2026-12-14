//! The right pane's host (NT-20, NV-11): the open task's detail with what only the app can run
//! wired in. The title row's asks (Add to Focus, Open full page, ⋯ → Save as template… and Track
//! time), the workspace's task key for the handle, and NT-56's Tracked row among the properties.

use std::rc::Rc;

use moduo_tasks_ui::detail_header::HeaderIntent;
use moduo_tasks_ui::focus_view::FocusIntent;
use moduo_ui::gpui::{div, prelude::*, AnyView, App, Context, Entity, Window};

use crate::tasks_frame::TasksFrame;
use crate::tasks_ops::StructureCmd;

/// The right pane: the open task's detail, its agent panel above.
pub struct DetailHost {
    frame: Entity<TasksFrame>,
}

impl DetailHost {
    pub fn new(frame: Entity<TasksFrame>, cx: &mut Context<Self>) -> Self {
        cx.observe(&frame, |_, _, cx| cx.notify()).detach();
        let detail = frame.read(cx).detail().clone();
        let (weak, places) = (frame.downgrade(), frame.read(cx).places().downgrade());
        let slot_frame = weak.clone();
        // The Tracked row is drawn inside the detail: it redraws when the timer's state moves.
        let time = frame.read(cx).time().clone();
        let d2 = detail.downgrade();
        cx.observe(&time, move |_, _, cx| {
            d2.update(cx, |_, cx| cx.notify()).ok();
        })
        .detach();
        detail.update(cx, |d, _| {
            d.on_header(move |intent, w, cx| match intent {
                HeaderIntent::ToggleFocus { id, queued } => {
                    let cmd = if queued {
                        FocusIntent::Remove { id }
                    } else {
                        FocusIntent::LineUp { ids: vec![id] }
                    };
                    crate::tasks_project::send(&weak, StructureCmd::Focus(cmd), cx);
                }
                HeaderIntent::OpenPage { id } => {
                    if let Some(f) = weak.upgrade() {
                        crate::tasks_open::open_page(&f, id, w, cx);
                    }
                }
                HeaderIntent::ClosePage => {
                    if let Some(f) = weak.upgrade() {
                        crate::tasks_open::close_page(&f, w, cx);
                    }
                }
                HeaderIntent::SaveAsTemplate { id } => {
                    let title = weak.upgrade().and_then(|f| {
                        f.read(cx)
                            .snapshot()
                            .tasks
                            .iter()
                            .find(|t| t.id == id)
                            .map(|t| t.title.clone())
                    });
                    if let (Some(p), Some(title)) = (places.upgrade(), title) {
                        crate::tasks_templates::open_save_as(&p, &id, &title, w, cx);
                    }
                }
                HeaderIntent::TrackTime { id } => {
                    if let Some(f) = weak.upgrade() {
                        crate::tasks_time::open_entries(&f, &id, cx);
                    }
                }
            });
            d.set_time_slot(Some(Rc::new(move |t, cx| {
                let f = slot_frame.upgrade()?;
                if !f.read(cx).can_edit() {
                    return None;
                }
                crate::tasks_time::detail_slot(&f, t, cx)
            })));
        });
        Self { frame }
    }
}

impl Render for DetailHost {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let f = self.frame.read(cx);
        // The full page shows the details in the centre; the pane shows the place's project
        // instead, as the web's does with nothing selected beside it (NT-55, NV-20).
        if f.opener().page().is_some() {
            return div()
                .size_full()
                .children(f.detail().read(cx).project_view());
        }
        let detail = f.detail().clone();
        let key = f
            .opener()
            .task_key_for(&f.snapshot().workspace_id)
            .and_then(|k| k.key.clone());
        let agent = crate::tasks_open::agent_panel(f, cx);
        detail.update(cx, |d, cx| d.set_task_key(key, cx));
        div()
            .size_full()
            .flex()
            .flex_col()
            .children(agent)
            .child(div().flex_1().min_h_0().child(detail))
    }
}

/// The right pane's view for the shell.
pub fn detail_host(frame: &Entity<TasksFrame>, cx: &mut App) -> AnyView {
    let frame = frame.clone();
    cx.new(|cx| DetailHost::new(frame, cx)).into()
}
