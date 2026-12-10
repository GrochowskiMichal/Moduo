//! The top bar's sync status (NT-8, `apps/app/src/components/app/sync-status.tsx`): "Offline"
//! while the network is gone, "Not up to date" when the copy couldn't be refreshed, "N waiting to
//! sync" while captures and check-offs wait. Nothing when all is sent.
//!
//! The traps this file exists for:
//!   - **The order.** Offline first; then a copy that couldn't be refreshed (a refused session, an
//!     ended trial: never shown as if it were live); then what is being sent.
//!   - **Fed, not owned.** The Tasks store publishes its offline flag, outbox length and sync
//!     error into the window state's [`SyncInput`] (from `poll`); this only reads it. The retry
//!     press is the caller's (the Tasks host reads the server again).

use moduo_ui::rune::{self, El};
use moduo_ui::text::{self, Family};
use moduo_ui::{icon, sp, theme, IconName, IconSize, Token};

/// What the status reads from the store's snapshot.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SyncInput {
    pub offline: bool,
    /// Writes waiting to sync.
    pub pending: usize,
    pub sync_error: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Glyph {
    CloudOff,
    Syncing,
}

/// What the top bar shows.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SyncStatus {
    pub words: String,
    pub tip: String,
    pub glyph: Glyph,
    /// A click reads the server again (the copy couldn't be refreshed).
    pub retry: bool,
}

impl SyncStatus {
    /// The accessible label: the words and the tip in full.
    pub fn label(&self) -> String {
        format!("{}. {}", self.words, self.tip)
    }
}

/// "2 waiting to sync": captures and check-offs kept on this device.
pub fn waiting_label(pending: usize) -> String {
    format!("{pending} waiting to sync")
}

/// The status for a snapshot; `None` when all is sent.
pub fn status_of(input: &SyncInput) -> Option<SyncStatus> {
    let SyncInput {
        offline,
        pending,
        sync_error,
    } = input;
    if !offline && *pending == 0 && sync_error.is_none() {
        return None;
    }
    let (words, tip) = if *offline {
        let words = if *pending > 0 {
            format!("Offline · {}", waiting_label(*pending))
        } else {
            "Offline".into()
        };
        (
            words,
            "You're offline. Tasks show the copy on this device; captures and check-offs sync when you're back.".into(),
        )
    } else if let Some(why) = sync_error {
        (
            "Not up to date".into(),
            format!("Tasks couldn't refresh ({why}). Click to try again."),
        )
    } else {
        (
            waiting_label(*pending),
            "Sending what you did offline.".into(),
        )
    };
    Some(SyncStatus {
        words,
        tip,
        glyph: if *offline || sync_error.is_some() {
            Glyph::CloudOff
        } else {
            Glyph::Syncing
        },
        retry: !offline && sync_error.is_some(),
    })
}

/// The status element for the top bar's slot (empty while all is sent). `on_retry` runs when
/// "Not up to date" is pressed.
pub fn element<S: 'static>(input: &SyncInput, on_retry: impl Fn(&mut S) + 'static) -> El {
    let status = status_of(input);
    let label = status
        .as_ref()
        .map_or_else(|| "Sync status".to_string(), SyncStatus::label);
    let retry = status.as_ref().is_some_and(|s| s.retry);
    let mut inner = rune::row().key("sync-status").label(label).center_y();
    if let Some(status) = status {
        let glyph = match status.glyph {
            Glyph::CloudOff => IconName::CloudOff,
            Glyph::Syncing => IconName::RefreshCw,
        };
        inner = inner
            .h(theme::px(Token::CtrlH))
            .gap(sp(1.5))
            .px(sp(2.0))
            .child(icon::icon_in(glyph, IconSize::Xs, Token::MutedForeground))
            .child(text::styled(
                status.words,
                text::font(Family::Sans, Token::TextXs, Token::FontWeightMedium),
                Token::MutedForeground,
            ));
    }
    let outer = rune::row().key("sync-status-retry").child(inner);
    if retry {
        // "Not up to date": a press reads the server again.
        moduo_ui::style::state_layer(
            outer
                .role("button")
                .focusable(true)
                .radius(theme::px(Token::RadiusMd))
                .on_press(on_retry),
            moduo_ui::style::Tone::Quiet,
            false,
        )
    } else {
        outer
    }
}
