//! NT-8 review: the top bar redraws when the Tasks store publishes its sync state.
//!
//! The trap: a status nobody is told about stays stale until something else redraws.

use moduo_app::sync_status::{self, SyncInput, TasksSync};
use moduo_ui::gpui::test::TestWindowExt as _;
use moduo_ui::gpui::{self, div, prelude::*, Context, TestAppContext, Window};

struct Bar;

impl Render for Bar {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        div().size_full().child(sync_status::element(cx))
    }
}

#[gpui::test]
fn the_status_redraws_after_a_publish(cx: &mut TestAppContext) {
    cx.update(moduo_ui::init);
    cx.update(|cx| cx.set_global(TasksSync::default()));
    let (_bar, vcx) = cx.add_window_view(|_, _| Bar);
    vcx.run_until_parked();
    vcx.update(|window, _| assert_eq!(window.find("sync-status").label(), Some("Sync status")));
    vcx.update(|_, cx| {
        TasksSync::publish(
            cx,
            SyncInput {
                offline: true,
                pending: 0,
                sync_error: None,
            },
        )
    });
    vcx.run_until_parked();
    vcx.update(|window, _| {
        assert_eq!(
            window.find("sync-status").label(),
            Some("Offline. You're offline. Tasks show the copy on this device; captures and check-offs sync when you're back.")
        )
    });
}
