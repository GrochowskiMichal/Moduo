//! The Board in the app (NT-38): one `TaskBoard` beside the List, shown when the place's Display layout
//! is Board. Its cursor is the frame's (one owner), its writes run as Tasks commands, and its folds
//! live in synced preferences under the Board's own key (`board_fold_key`).

use std::sync::Arc;

use moduo_tasks_core::display::TaskLayout;
use moduo_tasks_core::folds::board_fold_key;
use moduo_tasks_store::store::Snapshot;
use moduo_tasks_ui::board::TaskBoard;
use moduo_tasks_ui::words::clock;
use moduo_ui::gpui::{prelude::*, App, Entity, WeakEntity};

use crate::tasks_frame::TasksFrame;

/// The fold key of a place's board, for its Group by.
fn fold_key(ws: &str, place: &str, group: moduo_tasks_core::display::BoardGroupBy) -> String {
    board_fold_key(ws, place, &format!("{group:?}").to_lowercase())
}

/// The Board, wired to the frame.
pub fn mount_board(
    frame: WeakEntity<TasksFrame>,
    snapshot: Arc<Snapshot>,
    cx: &mut App,
) -> Entity<TaskBoard> {
    let board = cx.new(|_| TaskBoard::new(snapshot, clock()));
    let (f1, f2, f3, f4, f5) = (
        frame.clone(),
        frame.clone(),
        frame.clone(),
        frame.clone(),
        frame,
    );
    board.update(cx, |b, _| {
        b.on_cursor(move |id, _, cx| {
            f1.update(cx, |f, cx| f.select(id, cx)).ok();
        });
        b.on_intent(move |intent, _, cx| {
            let Some(f) = f2.upgrade() else { return };
            let (user, ws, can_edit) = {
                let f = f.read(cx);
                (
                    f.user().to_string(),
                    f.workspace().to_string(),
                    f.can_edit(),
                )
            };
            if let Some(engine) = crate::tasks_engine::engine(cx) {
                engine.act(&user, &ws, can_edit, intent);
            }
        });
        b.on_drop(move |write, _, cx| {
            let Some(f) = f3.upgrade() else { return };
            let (user, ws, can_edit) = {
                let f = f.read(cx);
                (
                    f.user().to_string(),
                    f.workspace().to_string(),
                    f.can_edit(),
                )
            };
            if let Some(engine) = crate::tasks_engine::engine(cx) {
                engine.drop_task(&user, &ws, can_edit, write);
            }
        });
        b.on_add(move |w, cx| {
            let Some(f) = f5.upgrade() else { return };
            let list = f.read(cx).list().clone();
            list.update(cx, |l, cx| l.open_capture(w, cx));
        });
        b.on_fold(move |key, folded, _, cx| {
            let Some(f) = f4.upgrade() else { return };
            let (ws, place, group) = {
                let f = f.read(cx);
                (
                    f.workspace().to_string(),
                    f.place(),
                    f.list().read(cx).display().board_group,
                )
            };
            let fk = fold_key(&ws, &place, group);
            let at = crate::prefs_sync::now_iso();
            crate::prefs_domain::SyncedPrefs::update(cx, |v| {
                crate::prefs_domain::set_tasks_fold(v, &fk, &key, folded, &at)
            });
        });
    });
    board
}

/// Keep the Board on the frame's place, display, cursor and folds; the Board when it shows.
pub fn sync_board(frame: &Entity<TasksFrame>, cx: &mut App) -> Option<Entity<TaskBoard>> {
    let (board, place, display, ws, snap, cursor, people) = {
        let f = frame.read(cx);
        let list = f.list().read(cx);
        (
            f.board().clone(),
            f.place(),
            list.display(),
            f.workspace().to_string(),
            f.snapshot(),
            list.cursor().map(str::to_string),
            list.people(),
        )
    };
    if display.layout != TaskLayout::Board {
        return None;
    }
    let fk = fold_key(&ws, &place, display.board_group);
    let folds = crate::prefs_domain::tasks_folds(&crate::prefs_domain::SyncedPrefs::value(cx), &fk)
        .into_iter()
        .collect();
    board.update(cx, |b, cx| {
        b.set_people(people, cx);
        b.set_snapshot(snap, cx);
        b.set_place(&place, cx);
        b.set_display(display.board_group, display.board_lanes, cx);
        b.set_order(display.order, cx);
        b.set_folds(folds, cx);
        b.set_cursor(cursor, cx);
    });
    Some(board)
}
