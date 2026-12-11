//! Where the app lives, in the window (ND-8, `moduo_updater::location`). A copy that can't
//! update itself (translocated, on the disk image, or in a folder the person can't write)
//! checks but never downloads: a newer build shows a quiet line with "Download the latest
//! version". A copy run translocated or from the disk image asks once to move to Applications:
//! Move copies it there, opens the copy and quits the usual way; Not now holds for 7 days.
//! Copy is provisional (Maciej ratifies it with the rest of native's chrome).

use std::path::{Path, PathBuf};
use std::time::SystemTime;

use moduo_config::build_info;
use moduo_ui::icon::IconName;
use moduo_ui::primitives::{AlertDialog, Button, ButtonSize, ButtonVariant, Overlays, Toast};
use moduo_ui::rune::{self, El, Tx};
use moduo_ui::{sp, theme, Token};
use moduo_updater::{
    applications_dir, clear_move_snooze, download_url, move_into, move_snoozed, open_after_exit,
    server_origin, snooze_move, Channel, Location,
};

use crate::signin::labelled;
use crate::window::AppState;

/// A Move's result, from its thread: the copy in Applications, or why not.
pub struct Moved(Result<PathBuf, String>);

/// Asks to move to Applications when `location` calls for it and no Not now holds at `now`.
pub fn offer_move(s: &mut AppState, location: Location, data_dir: &Path, now: SystemTime) {
    s.updates
        .data_dir
        .get_or_insert_with(|| data_dir.to_path_buf());
    s.updates.move_offer = location.offers_move() && !move_snoozed(data_dir, now);
}

/// Not now (or Esc): the question goes, and stays away for 7 days.
pub fn not_now(s: &mut AppState) {
    s.updates.move_offer = false;
    if let Some(dir) = &s.updates.data_dir {
        snooze_move(dir, SystemTime::now());
    }
}

/// Move: copies the app to /Applications (else ~/Applications) on a thread of its own.
pub fn move_now(s: &mut AppState) {
    s.updates.move_offer = false;
    if s.updates.moving {
        return;
    }
    if let Some(dir) = &s.updates.data_dir {
        clear_move_snooze(dir);
    }
    let (Some(bundle), Some(home)) = (crate::updates::this_bundle(), std::env::var_os("HOME"))
    else {
        tracing::warn!("updates: Move asked with no bundle or no home folder");
        return;
    };
    let target = applications_dir(Path::new("/Applications"), Path::new(&home));
    s.updates.moving = true;
    let post = s.io.poster(&s.updates.moved);
    let spawned = std::thread::Builder::new()
        .name("moduo-move".into())
        .spawn(move || {
            post.post(Moved(move_into(&bundle, &target)));
        });
    if let Err(err) = spawned {
        s.updates.moving = false;
        couldnt_move(s, &err.to_string());
    }
}

fn couldnt_move(s: &mut AppState, why: &str) {
    tracing::warn!("updates: Move to Applications failed: {why}");
    s.toasts.show(Toast::new(format!(
        "Couldn't move {} to Applications",
        crate::updates::product()
    )));
}

/// Drains a finished Move: opens the copy once this app has quit, and quits (never forced).
pub fn poll(s: &mut AppState) -> bool {
    let arrived = s.updates.moved.drain();
    let changed = !arrived.is_empty();
    for Moved(result) in arrived {
        s.updates.moving = false;
        let copy = match result {
            Ok(copy) => copy,
            Err(why) => {
                couldnt_move(s, &why);
                continue;
            }
        };
        match open_after_exit(std::process::id(), &copy) {
            Ok(()) => {
                tracing::info!(path = %copy.display(), "updates: moved to Applications, quitting");
                if let Some(handle) = &s.updates.menu {
                    handle.quit();
                }
            }
            Err(err) => couldnt_move(s, &err.to_string()),
        }
    }
    changed
}

/// "Move Moduo Native to Applications?" with Move and Not now.
pub fn move_dialog(s: &AppState, ov: &mut Overlays) {
    if !s.updates.move_offer {
        return;
    }
    let product = crate::updates::product();
    AlertDialog::new("move-to-applications")
        .title(format!("Move {product} to Applications?"))
        .description(format!(
            "{product} is running from the disk image or Downloads, so it can't update itself. Move it to Applications to get updates."
        ))
        .action("Move")
        .cancel("Not now")
        .on_close(not_now)
        .on_action(move_now)
        .build(ov);
}

/// The channel's latest disk image (production for a build with no channel).
pub fn latest_download() -> String {
    let channel = Channel::parse(build_info::current().channel).unwrap_or(Channel::Production);
    download_url(&server_origin(), channel)
}

/// The quiet line a copy that can't update itself shows once a newer build exists.
pub fn download_strip(s: &AppState) -> Option<El> {
    let version = s.updates.newer.as_deref()?;
    let url = latest_download();
    let words = format!(
        "{} {version} is available. This copy can't update itself.",
        crate::updates::product()
    );
    Some(
        rune::row()
            .key("download-line")
            .w_full()
            .items_center()
            .justify_center()
            .gap(sp(2.0))
            .px(sp(5.0))
            .py(sp(1.0))
            .border_sides([0.0, 0.0, 1.0, 0.0], theme::c(Token::Border))
            .fill(theme::c(Token::Muted))
            .child(labelled(
                "download-line-text",
                words,
                Token::TextXs,
                Token::MutedForeground,
            ))
            .child(
                Button::new("Download the latest version")
                    .key("download-latest")
                    .variant(ButtonVariant::Link)
                    .size(ButtonSize::Sm)
                    .trailing(IconName::ExternalLink)
                    .on_press_tx(move |_: &mut AppState, tx: &mut Tx| {
                        let _ = tx.open_url(&url);
                    })
                    .build(),
            ),
    )
}
