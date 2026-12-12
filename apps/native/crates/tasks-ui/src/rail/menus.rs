//! The rail's menus as data (old `rail_view.rs` `menu`, `area_menu`, `hairline`): a project's ⋯
//! and right-click, an area's ⋯, and the hairline's ⋯ (New project, New area, New view, Import,
//! Won't do, Templates, Show me around). The Inbox's menu offers only New project and New from template.

use moduo_tasks_core::sidebar::{bucket_color_options, stored_bucket_color};

use crate::choices::{Choice, Choices};
use crate::dialogs::OpenDialog;
use crate::intent::{RailIntent, TasksIntent};
use crate::templates::TemplateAsk;
use crate::ui::{TasksUi, UiRequest};

fn rail(intent: RailIntent) -> TasksIntent {
    TasksIntent::Rail(intent)
}

/// A project's menu (its ⋯ and right-click); `id` "inbox" (or the Inbox's id) for the Inbox's.
pub fn project_menu(t: &TasksUi, id: &str) -> Choices {
    let can_edit = *t.ctx.can_edit;
    let is_inbox = id == "inbox"
        || t.ctx
            .snapshot
            .buckets
            .iter()
            .any(|b| b.id == id && b.is_system);
    let mut items = vec![
        Choice::action(format!("rail-{id}-new-project"), "New project")
            .after_close()
            .ui(|t| t.rail.start_new_project(&t.ctx, &mut t.out)),
    ];
    if can_edit {
        items.push(
            Choice::action(
                format!("rail-{id}-new-from-template"),
                "New project from template…",
            )
            .after_close()
            .ui(|t| {
                t.out
                    .request(UiRequest::OpenTemplateDialog(TemplateAsk::NewProject))
            }),
        );
    }
    if is_inbox || !can_edit {
        return Choices::new(items);
    }
    let pid = id.to_string();
    let p = pid.clone();
    items.push(
        Choice::action(format!("rail-{id}-rename"), "Rename")
            .after_close()
            .ui(move |t| t.rail.start_rename(&p, &t.ctx, &mut t.out)),
    );
    items.push(
        Choice::action(format!("rail-{id}-duplicate"), "Duplicate…")
            .after_close()
            .ui({
                let p = pid.clone();
                move |t| {
                    t.out
                        .request(UiRequest::OpenTemplateDialog(TemplateAsk::Duplicate {
                            project_id: p.clone(),
                        }))
                }
            }),
    );
    items.push(Choice::separator());
    items.push(Choice::label("Colour"));
    for opt in bucket_color_options() {
        let color = stored_bucket_color(opt.value).map(str::to_string);
        items.push(
            Choice::action(
                format!("rail-{id}-color-{}", opt.value.as_str()),
                opt.label.clone(),
            )
            .out(rail(RailIntent::ColorProject {
                id: pid.clone(),
                color,
            })),
        );
    }
    items.push(Choice::separator());
    let p = pid.clone();
    items.push(
        Choice::action(format!("rail-{id}-archive"), "Archive…")
            .after_close()
            .ui(move |t| {
                t.out
                    .request(UiRequest::OpenDialog(OpenDialog::Archive(p.clone())))
            }),
    );
    let p = pid;
    items.push(
        Choice::action(format!("rail-{id}-delete"), "Delete project…")
            .after_close()
            .ui(move |t| {
                t.out
                    .request(UiRequest::OpenDialog(OpenDialog::DeleteProject(p.clone())))
            }),
    );
    Choices::new(items)
}

/// An area's ⋯: Rename (in place) and Delete area; nothing without edit rights.
pub fn area_menu(t: &TasksUi, id: &str) -> Choices {
    if !*t.ctx.can_edit {
        return Choices::default();
    }
    let key = super::area_key(id);
    Choices::new(vec![
        Choice::action(format!("rail-area-{id}-rename"), "Rename")
            .after_close()
            .ui(move |t| t.rail.start_rename(&key, &t.ctx, &mut t.out)),
        Choice::action(format!("rail-area-{id}-delete"), "Delete area")
            .out(rail(RailIntent::DeleteArea { id: id.into() })),
    ])
}

/// The hairline's ⋯ (`SidebarHairline`, `bucket-rail.tsx` :749): above it is yours, below it is
/// shared. New project, New area, New view, Import, Won't do, Templates and "Show me around"
/// (reopens Tasks' first-visit modal, AO-10).
pub fn hairline_menu(t: &TasksUi) -> Choices {
    let can_edit = *t.ctx.can_edit;
    let mut items = Vec::new();
    if can_edit {
        items.push(
            Choice::action("rail-menu-new-project", "New project")
                .after_close()
                .ui(|t| t.rail.start_new_project(&t.ctx, &mut t.out)),
        );
        items.push(
            Choice::action("rail-menu-new-from-template", "New project from template…")
                .after_close()
                .ui(|t| {
                    t.out
                        .request(UiRequest::OpenTemplateDialog(TemplateAsk::NewProject))
                }),
        );
        items.push(
            Choice::action("rail-menu-new-area", "New area…")
                .after_close()
                .ui(|t| t.rail.start_new_area(&t.ctx, &mut t.out)),
        );
    }
    items.push(
        Choice::action("rail-new-view", "New view")
            .after_close()
            .ui(new_view),
    );
    if can_edit {
        items.push(
            Choice::action("rail-import", "Import tasks…")
                .after_close()
                .ui(|t| t.out.request(UiRequest::OpenImport)),
        );
    }
    items.push(Choice::separator());
    items.push(Choice::action("rail-wontdo", "Won’t do").ui(|t| t.rail.pick("wontdo", &mut t.out)));
    items.push(
        Choice::action("rail-templates", "Templates").ui(|t| t.rail.pick("templates", &mut t.out)),
    );
    items.push(Choice::separator());
    // Opens a dialog: after the menu closes.
    items.push(
        Choice::action("rail-show-me-around", "Show me around")
            .after_close()
            .ui(|t| t.out.request(UiRequest::OpenDialog(OpenDialog::Welcome))),
    );
    Choices::new(items)
}

/// "New view" (the ⋯, the Views header's +): the name field under the views opens; the app
/// hears `RailIntent::NewView` and may follow it.
pub fn new_view(t: &mut TasksUi) {
    t.views.start_naming(&t.ctx, &mut t.out);
    t.out.push(rail(RailIntent::NewView));
}
