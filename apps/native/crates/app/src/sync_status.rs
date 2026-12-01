//! The top bar's sync status (NT-8, `apps/app/src/components/app/sync-status.tsx`): "Offline"
//! while the network is gone, "Not up to date" when the copy couldn't be refreshed, "N waiting to
//! sync" while captures and check-offs wait. Nothing when all is sent.
//!
//! The traps this file exists for:
//!   - **The order.** Offline first; then a copy that couldn't be refreshed (a refused session, an
//!     ended trial: never shown as if it were live); then what is being sent.
//!   - **Fed, not owned.** The store runs where the Tasks module starts it (NT-14); it publishes
//!     its offline flag, its outbox length and its sync error into `TasksSync` (`publish` redraws the windows), and
//!     this reads them. The retry click (`reload`) is wired there too.

use std::sync::{Arc, Mutex};

use moduo_ui::gpui::{div, prelude::*, App, Global, SharedString};
use moduo_ui::icon::{Icon, IconName, IconSize};
use moduo_ui::space::sp;
use moduo_ui::text::{self, Family};
use moduo_ui::theme;
use moduo_ui::tokens::Token;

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

/// The Tasks store's sync state for the session (the store publishes into it).
#[derive(Clone, Default)]
pub struct TasksSync(Arc<Mutex<SyncInput>>);

impl Global for TasksSync {}

impl TasksSync {
    /// The store's new state: kept, and every window redraws (the top bar reads it). Observers
    /// of the global are told too.
    pub fn publish(cx: &mut App, input: SyncInput) {
        let sync = cx.default_global::<TasksSync>().clone();
        let changed = sync.0.lock().map(|mut now| {
            let changed = *now != input;
            *now = input;
            changed
        });
        if changed.unwrap_or(true) {
            cx.update_global::<TasksSync, _>(|_, _| {});
            cx.refresh_windows();
        }
    }

    pub fn get(&self) -> SyncInput {
        self.0.lock().map(|s| s.clone()).unwrap_or_default()
    }
}

/// The retry click's target: the open workspace's store reads the server now (`sync_now`).
/// Set by the Tasks frame for the store it shows.
#[derive(Clone)]
pub struct SyncRetry(pub Arc<dyn Fn() + Send + Sync>);

impl Global for SyncRetry {}

/// The status element for the top bar's slot (empty while all is sent).
pub fn element(cx: &App) -> impl IntoElement {
    let status = cx
        .try_global::<TasksSync>()
        .and_then(|s| status_of(&s.get()));
    let label: SharedString = status
        .as_ref()
        .map_or_else(|| "Sync status".to_string(), SyncStatus::label)
        .into();
    let retry = status.as_ref().is_some_and(|s| s.retry);
    let shown = status.map(|status| {
        let icon = match status.glyph {
            Glyph::CloudOff => IconName::CloudOff,
            Glyph::Syncing => IconName::RefreshCw,
        };
        let words: SharedString = status.words.into();
        div()
            .flex()
            .items_center()
            .h(sp(8.))
            .gap(sp(1.5))
            .px(sp(2.))
            .text_color(theme::color(cx, Token::MutedForeground))
            .child(Icon::new(icon).size(IconSize::Xs))
            .child(text::font(
                div().child(words),
                Family::Sans,
                Token::TextXs,
                Token::FontWeightMedium,
                cx,
            ))
    });
    let status = moduo_ui::findable(div().id("sync-status").aria_label(label))
        .flex()
        .items_center()
        .children(shown);
    // "Not up to date": a click reads the server again.
    div()
        .id("sync-status-retry")
        .flex()
        .when(retry, |el| {
            el.cursor_pointer().on_click(|_, _, cx| {
                if let Some(retry) = cx.try_global::<SyncRetry>() {
                    (retry.0)();
                }
            })
        })
        .child(status)
}
