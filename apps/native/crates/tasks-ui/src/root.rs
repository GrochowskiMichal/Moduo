//! The Tasks module laid out (old app `tasks_frame.rs` `RailPane`, `CenterPane` and
//! `tasks_places::center`, the detail host): the rail, the centre by place (the full page, Focus,
//! Templates, Trash, or the view header over the List, the Board or the Timeline), the right pane
//! (the task, the bulk panel or the project panel), and every open dialog or sheet pushed into the
//! window's overlay layer.
//!
//! The app's shell owns the resizable panels (`panels::shell`), so it takes the three panes from
//! [`tasks_panes`]; [`tasks_view`] lays them out side by side for a host without a shell (tests,
//! the gallery).

use moduo_tokens::Token;
use moduo_ui::primitives::Overlays;
use moduo_ui::rune::{self, El};
use moduo_ui::{sp, theme};

use crate::host::TasksHost;
use crate::list::{list_view, view_header_view};
use crate::ui::{Centre, TasksUi};

/// The module's three panes for the app's shell.
pub struct TasksPanes {
    /// The rail (places, projects, views).
    pub rail: El,
    /// The centre, by place.
    pub centre: El,
    /// The right pane (`detail`).
    pub detail: El,
}

/// The centre's padding (React's): the text column starts `--panel-inset` in from the panel's
/// edge, the title line `--panel-title-top` under it (`--panel-pad` plus half of what a
/// `--row-h` row has over the 28 px header line), and `--panel-inset` under the last line
/// (`feature-panels-shell.tsx`'s padding).
fn padded(body: El) -> El {
    // The panel's 1px border sits outside the web's padding box (CSS border-box), inside Rune's.
    let border = 1.0; // design-literal: the panel's hairline border width
    let title_top = theme::px(Token::PanelPad) + (theme::px(Token::RowH) - sp(7.)) / 2.;
    rune::col()
        .w_full()
        .h_full()
        .min_h(0.0)
        .px(theme::px(Token::PanelInset) + border)
        .pt(title_top + border)
        .pb(theme::px(Token::PanelInset) + border)
        .child(body.grow(1.0).min_h(0.0))
}

/// The view header (its own region inside the centre's: the List's rows can change under it).
pub fn header_region<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    ov.region("view-header-block", |ov| view_header_view::<S>(t, ov))
}

/// The centre (`tasks_places::center`), keyed `tasks-center` and named by its place.
pub fn centre_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    let body = match t.centre() {
        Centre::Page => padded(crate::full_page::full_page_view::<S>(t, ov)),
        Centre::Focus => padded(crate::focus::focus_view::<S>(t, ov)),
        Centre::Templates => crate::templates::templates_view::<S>(t, ov),
        Centre::Trash => crate::trash::trash_view::<S>(t, ov),
        Centre::List => padded(list_view::<S>(t, ov)),
        // One view header for every layout (`plan-view-header.tsx`): the List draws its own; the
        // same one goes over the Board and the Timeline.
        Centre::Board => padded(
            rune::col()
                .w_full()
                .h_full()
                .min_h(0.0)
                .child(header_region::<S>(t, ov))
                .child(crate::board::board_view::<S>(t, ov).grow(1.0).min_h(0.0)),
        ),
        Centre::Timeline => padded(
            rune::col()
                .w_full()
                .h_full()
                .min_h(0.0)
                .child(header_region::<S>(t, ov))
                .child(
                    crate::timeline::timeline_view::<S>(t, ov)
                        .grow(1.0)
                        .min_h(0.0),
                ),
        ),
    };
    rune::col()
        .key("tasks-center")
        .label(format!("Place: {}", *t.ctx.place))
        .w_full()
        .h_full()
        .min_h(0.0)
        .child(body.grow(1.0).min_h(0.0))
}

/// The overlays every Tasks frame carries: quick add, the time sheet, the template dialog, the
/// import, and the modal dialogs (one at a time). Call once per view pass.
pub fn tasks_overlays<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) {
    crate::capture::capture_view::<S>(t, ov);
    crate::time::time_view::<S>(t, ov);
    crate::templates::template_dialog_view::<S>(t, ov);
    crate::import::import_view::<S>(t, ov);
    crate::dialogs::dialogs_view::<S>(t, ov);
}

/// The three panes, with every floating surface they and the module open pushed into `ov`.
pub fn tasks_panes<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> TasksPanes {
    // One region per pane, keyed as the pane's root: each builds again only when a `Tracked`
    // value it read was written (a cursor move rebuilds the centre and the detail, never the
    // rail). The module's dialogs read little and build every pass.
    let rail = ov.region("rail", |ov| crate::rail::rail_view::<S>(t, ov));
    let centre = ov.region("tasks-center", |ov| centre_view::<S>(t, ov));
    let detail = ov.region("detail", |ov| crate::detail::detail_view::<S>(t, ov));
    tasks_overlays::<S>(t, ov);
    TasksPanes {
        rail,
        centre,
        detail,
    }
}

/// The Tasks module side by side, `--panel-gap` apart: rail | centre | right pane. The caller
/// mounts `ov` above it (`moduo_ui::primitives::root`).
pub fn tasks_view<S: TasksHost>(t: &TasksUi, ov: &mut Overlays) -> El {
    let TasksPanes {
        rail,
        centre,
        detail,
    } = tasks_panes::<S>(t, ov);
    let pane = |key: &str, el: El| {
        rune::col()
            .key(key)
            .h_full()
            .min_h(0.0)
            .min_w(0.0)
            .padding(theme::px(Token::PanelPad))
            .child(el.grow(1.0).min_h(0.0))
    };
    rune::row()
        .key("tasks")
        .w_full()
        .h_full()
        .min_h(0.0)
        .gap(theme::px(Token::PanelGap))
        .child(pane("tasks-rail", rail).w(sp(64.)))
        .child(
            rune::col()
                .key("tasks-centre-pane")
                .h_full()
                .min_h(0.0)
                .min_w(0.0)
                .grow(1.0)
                .child(centre),
        )
        .child(pane("tasks-detail", detail).w(sp(100.)))
}
