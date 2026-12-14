use std::{
    fs,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};

use tauri::menu::Menu;
use tauri::menu::MenuItem;
#[cfg(target_os = "macos")]
use tauri::menu::{AboutMetadata, PredefinedMenuItem, Submenu, HELP_SUBMENU_ID, WINDOW_SUBMENU_ID};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

pub mod auth;
/// Over-the-air UI bundles (specs/ship-fast.md, SF-3).
pub mod bundle;
pub mod commands;
pub mod config;
pub mod domain;
pub mod identity_acl;
pub mod install_id;
pub mod keychain;
/// The rebuilt mail engine (specs/mail-rebuild.md).
pub mod mail;
pub mod migration_legacy;
pub mod native_api;
pub mod navigation;
pub mod store_redb;
/// Cloud-sync worker (redb ↔ Supabase). Superseded by the JS `notesV2` engine for
/// the cloud build; kept behind the future offline/"lite" feature, not compiled by default.
#[cfg(feature = "lite")]
pub mod sync;

pub struct AppState {
    pub config: config::AppConfig,
    pub session: Mutex<Option<auth::AuthSession>>,
    pub store: std::sync::Arc<store_redb::RedbStore>,
    pub acl: identity_acl::AclManager,
    /// Desktop confirm-before-quit opt-in, mirrored from the webview-only
    /// `confirmBeforeQuit` preference (which lives only in the webview store) so the
    /// native quit handlers (the custom Quit menu item for ⌘Q and the window
    /// `CloseRequested` handler) can read it synchronously. Pushed by the webview on
    /// boot and on every toggle via `set_confirm_before_quit`.
    pub confirm_before_quit: Mutex<bool>,
    /// True while a quit-confirm dialog is already open. The dialog is non-blocking, so
    /// it returns immediately and leaves the event loop live — a repeated ⌘Q (or another
    /// close) would otherwise stack a second dialog. Cleared when the user cancels.
    pub quit_prompt_open: AtomicBool,
    /// Keep running in the menu bar when the window closes (TV-D12, on by default):
    /// closing hides the window, so reminders still arrive as OS notifications.
    /// Mirrored from the webview's `keepInMenuBar` preference by `set_keep_in_menu_bar`.
    pub keep_in_menu_bar: AtomicBool,
    /// Whether the menu-bar icon was built. Without it (a Linux desktop with no tray
    /// host) a hidden window could never come back, so closing quits as before.
    pub tray_ready: AtomicBool,
    /// Where we remember that "Reminders won't arrive while Moduo is quit" was shown
    /// (once per install).
    pub quit_notice_marker: PathBuf,
    /// Background cloud-sync worker. Present only when signed in with a Supabase JWT.
    /// Feature-gated behind the future offline/"lite" build.
    #[cfg(feature = "lite")]
    pub sync_worker: Mutex<Option<sync::SyncHandle>>,
}

impl AppState {
    fn new(db_path: PathBuf) -> anyhow::Result<Self> {
        let quit_notice_marker = db_path
            .parent()
            .map(|dir| dir.join("quit-reminder-notice.shown"))
            .unwrap_or_else(|| PathBuf::from("quit-reminder-notice.shown"));
        let config = config::AppConfig::from_env();
        if let Some(parent) = db_path.parent() {
            fs::create_dir_all(parent)?;
        }
        let store = store_redb::RedbStore::open(&db_path)?;
        let acl = identity_acl::AclManager::new();
        let _ = acl.get_or_create_identity(&store)?;

        let session = store
            .kv_get("auth", "session-cache")
            .ok()
            .flatten()
            .and_then(|value| serde_json::from_value::<auth::AuthSession>(value).ok());

        let store = std::sync::Arc::new(store);

        Ok(Self {
            config,
            session: Mutex::new(session),
            store,
            acl,
            confirm_before_quit: Mutex::new(false),
            quit_prompt_open: AtomicBool::new(false),
            keep_in_menu_bar: AtomicBool::new(true),
            tray_ready: AtomicBool::new(false),
            quit_notice_marker,
            #[cfg(feature = "lite")]
            sync_worker: Mutex::new(None),
        })
    }
}

fn perform_one_time_auth_v3_reset(
    app: &tauri::AppHandle,
    _config: &config::AppConfig,
) -> anyhow::Result<PathBuf> {
    let app_data_root = app
        .path()
        .app_data_dir()
        .map_err(|e| anyhow::anyhow!(e.to_string()))?;
    let data_root = app_data_root.join("moduo");
    let marker = data_root.join("migrations").join("auth_v3_full_reset.done");
    let db_path = data_root.join("moduo_desktop.redb");

    if !marker.exists() {
        let _ = fs::remove_file(&db_path);
        let _ = fs::remove_file(PathBuf::from("moduo_desktop.redb"));
        let _ = fs::remove_file(PathBuf::from("src-tauri/moduo_desktop.redb"));

        let marker_parent = marker
            .parent()
            .ok_or_else(|| anyhow::anyhow!("invalid_reset_marker_path"))?;
        fs::create_dir_all(marker_parent)?;
        fs::write(&marker, chrono::Utc::now().to_rfc3339())?;
    }

    Ok(db_path)
}

/// Menu id of our custom Quit item. macOS's predefined Quit (`PredefinedMenuItem::quit`)
/// calls `NSApplication terminate:` directly, which bypasses every preventable event — so
/// confirm-before-quit could never intercept ⌘Q (it went straight to `RunEvent::Exit`).
/// Routing ⌘Q through a custom item lets `on_menu_event` honour the toggle. DF-19f-quit.
const QUIT_MENU_ID: &str = "moduo-quit";

/// The main window is created hidden (`visible: false`) and the webview shows it after
/// React's first commit (`apps/app/src/lib/show-window.ts`), so launch never flashes a
/// blank frame. If the webview never gets there (a crashed bundle, a stale build without
/// the hook), show it anyway after this delay.
const WINDOW_SHOW_FALLBACK: std::time::Duration = std::time::Duration::from_secs(2);

/// Build the application menu. On macOS this mirrors `tauri::menu::Menu::default` (v2.11)
/// EXACTLY — same App/File/Edit/View/Window/Help structure so Copy/Paste/Undo/Fullscreen/
/// Minimize/etc. and their shortcuts keep working — EXCEPT the App menu's Quit is a custom
/// `MenuItem` (id `QUIT_MENU_ID`, ⌘Q) instead of the predefined Quit, so ⌘Q fires
/// `on_menu_event` and confirm-before-quit can prompt first. Non-macOS (not a shipping
/// target) keeps the stock default menu. DF-19f-quit.
#[cfg(target_os = "macos")]
fn build_app_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let pkg_info = app.package_info();
    let config = app.config();
    let about_metadata = AboutMetadata {
        name: Some(pkg_info.name.clone()),
        version: Some(pkg_info.version.to_string()),
        copyright: config.bundle.copyright.clone(),
        authors: config.bundle.publisher.clone().map(|p| vec![p]),
        ..Default::default()
    };

    let quit = MenuItem::with_id(app, QUIT_MENU_ID, "Quit Moduo", true, Some("CmdOrCtrl+Q"))?;

    let app_menu = Submenu::with_items(
        app,
        pkg_info.name.clone(),
        true,
        &[
            &PredefinedMenuItem::about(app, None, Some(about_metadata))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;

    let file_menu = Submenu::with_items(
        app,
        "File",
        true,
        &[&PredefinedMenuItem::close_window(app, None)?],
    )?;

    let edit_menu = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;

    let view_menu = Submenu::with_items(
        app,
        "View",
        true,
        &[&PredefinedMenuItem::fullscreen(app, None)?],
    )?;

    let window_menu = Submenu::with_id_and_items(
        app,
        WINDOW_SUBMENU_ID,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;

    let help_menu = Submenu::with_id_and_items(app, HELP_SUBMENU_ID, "Help", true, &[])?;

    Menu::with_items(
        app,
        &[
            &app_menu,
            &file_menu,
            &edit_menu,
            &view_menu,
            &window_menu,
            &help_menu,
        ],
    )
}

#[cfg(not(target_os = "macos"))]
fn build_app_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    Menu::default(app)
}

/// Read the mirrored confirm-before-quit opt-in. Recover on a poisoned lock rather than
/// fail-open, so a mid-write panic still honours the user's choice.
fn confirm_before_quit_enabled(app: &AppHandle) -> bool {
    let state = app.state::<AppState>();
    let enabled = match state.confirm_before_quit.lock() {
        Ok(guard) => *guard,
        Err(poisoned) => *poisoned.into_inner(),
    };
    enabled
}

/// Show the native "quit?" confirm; on Quit, exit the app. Only ONE dialog at a time —
/// `quit_prompt_open` guards against a repeated gesture stacking a second dialog while one
/// is open (the non-blocking `.show()` returns immediately). Cancel clears the guard so a
/// later gesture prompts again. `app.exit(0)` runs the normal shutdown (→ `RunEvent::Exit`
/// worker cleanup); it is safe here because this runs from a deferred event callback, not
/// from inside a `RunEvent` handler (where re-entering the exit loop is forbidden).
fn prompt_quit_confirm(app: &AppHandle) {
    if app
        .state::<AppState>()
        .quit_prompt_open
        .swap(true, Ordering::SeqCst)
    {
        return;
    }
    let app = app.clone();
    app.dialog()
        .message("Are you sure you want to quit Moduo?")
        .title("Quit Moduo")
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Quit".to_string(),
            "Cancel".to_string(),
        ))
        .show(move |confirmed| {
            if confirmed {
                app.exit(0);
            } else {
                app.state::<AppState>()
                    .quit_prompt_open
                    .store(false, Ordering::SeqCst);
            }
        });
}

/// Whether closing the window keeps Moduo running in the menu bar (TV-D12): the person
/// wants it, and there's a way back (the menu-bar icon, or the Dock on macOS).
fn keep_in_menu_bar(app: &AppHandle) -> bool {
    let state = app.state::<AppState>();
    state.keep_in_menu_bar.load(Ordering::SeqCst)
        && (state.tray_ready.load(Ordering::SeqCst) || cfg!(target_os = "macos"))
}

/// Bring the main window back (tray click, "Open Moduo", the Dock icon).
fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// The first time someone who keeps Moduo in the menu bar quits it, say once that
/// reminders stop while it's quit (spec §13 edge cases), with Quit / Cancel. Returns
/// true when the notice took over the quit (it exits on Quit itself).
fn quit_reminder_notice(app: &AppHandle) -> bool {
    if !keep_in_menu_bar(app) {
        return false;
    }
    let state = app.state::<AppState>();
    if state.quit_notice_marker.exists() {
        return false;
    }
    if state.quit_prompt_open.swap(true, Ordering::SeqCst) {
        return true;
    }
    if let Some(parent) = state.quit_notice_marker.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let _ = fs::write(&state.quit_notice_marker, chrono::Utc::now().to_rfc3339());
    let app = app.clone();
    app.dialog()
        .message("Reminders won't arrive while Moduo is quit. Closing the window instead keeps it running in the menu bar.")
        .title("Quit Moduo")
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Quit".to_string(),
            "Cancel".to_string(),
        ))
        .show(move |confirmed| {
            if confirmed {
                app.exit(0);
            } else {
                app.state::<AppState>()
                    .quit_prompt_open
                    .store(false, Ordering::SeqCst);
            }
        });
    true
}

/// Unified quit gate for the app-level ⌘Q gesture (custom Quit menu item) and the
/// tray's Quit. The one-time reminder notice first, then the confirm when the toggle
/// is on, otherwise exits immediately.
fn request_app_quit(app: &AppHandle) {
    if quit_reminder_notice(app) {
        return;
    }
    if confirm_before_quit_enabled(app) {
        prompt_quit_confirm(app);
    } else {
        app.exit(0);
    }
}

const TRAY_OPEN_ID: &str = "moduo-tray-open";
const TRAY_QUIT_ID: &str = "moduo-tray-quit";

/// The menu-bar icon (TV-D12): Moduo keeps running there when its window closes, so
/// reminders still arrive. Click (or "Open Moduo") brings the window back.
fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, TRAY_OPEN_ID, "Open Moduo", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, TRAY_QUIT_ID, "Quit Moduo", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let mut tray = TrayIconBuilder::with_id("moduo-tray")
        .tooltip("Moduo")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            TRAY_OPEN_ID => show_main_window(app),
            TRAY_QUIT_ID => request_app_quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        // No webview or frame may navigate to a foreign web origin (MOD-574).
        .plugin(navigation::guard())
        .plugin(tauri_plugin_dialog::init())
        // Focus phase-end alerts (TV-F1): the JS engine fires them at the computed
        // time; the plugin can't schedule on desktop.
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_process::init())
        .manage(mail::deeplink::MailtoInbox::default())
        // OTA UI bundles (SF-3): overriding Tauri's own `tauri` scheme keeps the
        // `tauri://localhost` origin (and its storage); see bundle/mod.rs.
        .manage(bundle::host::BundleHost::default())
        .manage(commands::di_runner::DiRunnerState::default())
        .manage(commands::di_terminal::DiTerminalState::default())
        .register_asynchronous_uri_scheme_protocol("tauri", bundle::host::protocol)
        .menu(build_app_menu)
        // ⌘Q (and the Apple-menu Quit) fire our custom Quit item here, NOT the predefined
        // Quit — so we can confirm before terminating. See `build_app_menu`.
        .on_menu_event(|app, event| {
            if event.id().as_ref() == QUIT_MENU_ID {
                request_app_quit(app);
            }
        })
        // Window close (red button / ⌘W / File → Close Window) raises `CloseRequested`,
        // which ⌘Q does NOT — so the two gestures are disjoint on macOS (no double prompt).
        // When opted in, prevent the native close and confirm first; the dialog exits on
        // Quit and keeps the window on Cancel. Off → let it close natively (unchanged).
        // Scoped to the "main" window: closing this single-window app IS quitting it, but a
        // future secondary window (OAuth/preview popup) should close on its own, not prompt.
        // TV-D12: with "keep running in the menu bar" on (the default), closing the main
        // window only hides it, so reminders keep arriving; the tray and the Dock bring it
        // back, and quitting is ⌘Q or the tray's Quit.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() != "main" {
                    return;
                }
                if keep_in_menu_bar(window.app_handle()) {
                    api.prevent_close();
                    let _ = window.hide();
                } else if confirm_before_quit_enabled(window.app_handle()) {
                    api.prevent_close();
                    prompt_quit_confirm(window.app_handle());
                }
            }
        })
        .setup(|app| {
            // Off the main thread: startup reads and checks the bundle directories.
            let bundle_app = app.handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                bundle_app.state::<bundle::host::BundleHost>().ensure_started(&bundle_app);
            });
            // The updater is registered here, not on the builder, because it sends this
            // install's id (for staged rollouts) and the id lives in the app data folder.
            let data_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
            let install_id = install_id::load_or_create(&data_dir.join("moduo"));
            app.handle().plugin(
                tauri_plugin_updater::Builder::new()
                    .header(install_id::HEADER, install_id)
                    .map_err(|e| e.to_string())?
                    .build(),
            )?;
            let config = config::AppConfig::from_env();
            let db_path =
                perform_one_time_auth_v3_reset(app.handle(), &config).map_err(|e| e.to_string())?;
            let state = AppState::new(db_path).map_err(|e| e.to_string())?;
            app.manage(state);
            let mail_events = commands::mail_events::MailEvents::default();
            // The rebuilt engine (MR-16a): it starts per user on sign-in
            // (`auth_set_cloud_session`), after the one-time legacy cutover.
            app.manage(mail::host::MailHost::new(mail_events.0.clone()));
            app.manage(mail_events);
            // A tray that fails to build (no menu bar on this desktop) never stops the app;
            // closing the window then quits as before (see `keep_in_menu_bar`).
            match build_tray(app.handle()) {
                Ok(()) => app
                    .state::<AppState>()
                    .tray_ready
                    .store(true, Ordering::SeqCst),
                Err(err) => eprintln!("[tray] not available: {err}"),
            }
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(WINDOW_SHOW_FALLBACK).await;
                if let Some(window) = handle.get_webview_window("main") {
                    if !window.is_visible().unwrap_or(true) {
                        let _ = window.show();
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::bundle::bundle_ack,
            commands::di_runner::di_runner_check,
            commands::di_runner::di_runner_device,
            commands::di_runner::di_runner_set_key,
            commands::di_runner::di_runner_has_key,
            commands::di_runner::di_runner_forget_key,
            commands::di_runner::di_runner_start,
            commands::di_runner::di_runner_stop,
            commands::di_runner::di_runner_pick_folder,
            commands::di_runner::di_runner_folder,
            commands::di_runner::di_runner_clear_folder,
            commands::di_runner::di_runner_seat,
            commands::di_runner::di_runner_set_seat,
            commands::claude_seats::claude_seats_list,
            commands::di_terminal::di_terminal_open,
            commands::di_terminal::di_terminal_write,
            commands::di_terminal::di_terminal_resize,
            commands::di_terminal::di_terminal_close,
            commands::di_terminal::di_terminal_close_all,
            commands::bundle::bundle_check,
            commands::bundle::bundle_apply,
            commands::auth::auth_set_cloud_session,
            commands::mail_events::mail_subscribe,
            commands::mail_compose::mail_save_draft,
            commands::mail_compose::mail_stage_attachment_bytes,
            commands::mail_compose::mail_pick_attachments,
            commands::mail_compose::mail_unstage_attachment,
            commands::mail_compose::mail_get_draft,
            commands::mail_compose::mail_list_drafts,
            commands::mail_compose::mail_discard_draft,
            commands::mail_compose::mail_queue_send,
            commands::mail_compose::mail_undo_send,
            commands::mail_compose::mail_list_outbox,
            commands::mail_compose::mail_resend_unconfirmed,
            commands::mail_compose::mail_discard_unconfirmed,
            commands::mail_compose::mail_size_limit,
            commands::mail_compose::mail_correspondents,
            commands::mail_compose::mail_storage_stats,
            commands::mail_compose::mail_set_disk_cap,
            commands::mail_compose::mail_clear_attachments,
            commands::mail_compose::mail_clear_downloaded,
            commands::mail_compose::mail_is_default_app,
            commands::mail_compose::mail_make_default_app,
            mail::deeplink::mail_take_mailto,
            commands::mail_engine::mail_list_accounts,
            commands::mail_engine::mail_list_mailboxes,
            commands::mail_engine::mail_list_threads,
            commands::mail_engine::mail_counts,
            commands::mail_engine::mail_get_thread,
            commands::mail_engine::mail_apply_op,
            commands::mail_engine::mail_undo_op,
            commands::mail_engine::mail_list_failed_ops,
            commands::mail_engine::mail_retry_op,
            commands::mail_engine::mail_discard_op,
            commands::mail_engine::mail_search,
            commands::mail_engine::mail_set_foreground,
            commands::mail_engine::mail_explain,
            commands::mail_engine::mail_set_image_allow,
            commands::mail_engine::mail_apply_rule_existing,
            commands::mail_reader::mail_get_raw_message,
            commands::mail_reader::mail_attachment_file,
            commands::mail_reader::mail_reveal_attachment,
            commands::mail_reader::mail_get_invite,
            commands::mail_reader::mail_rsvp,
            commands::mail_reader::mail_unsubscribe_plan,
            commands::mail_reader::mail_unsubscribe,
            commands::mail_reader::mail_avatar,
            commands::mail_reader::mail_set_reader_prefs,
            commands::mail_reader::mail_set_visible,
            commands::mail_reader::mail_open_folder,
            commands::mail_reader::mail_backfill,
            commands::mail_reader::mail_cancel_backfill,
            commands::mail_reader::mail_set_follow_up,
            commands::mail_reader::mail_release_new_senders,
            commands::mail_accounts::mail_connect_password,
            commands::mail_accounts::mail_connect_oauth,
            commands::mail_accounts::mail_disconnect,
            commands::mail_accounts::mail_forget_signed_in_user,
            commands::mail_accounts::mail_set_history_depth,
            commands::mail_accounts::mail_sync_now,
            commands::mail_accounts::mail_set_classify_items,
            commands::mail_accounts::mail_search_server,
            commands::notes::notes_list,
            commands::notes::notes_get_doc_state,
            #[cfg(feature = "lite")]
            commands::tasks_module::tasks_module_list,
            #[cfg(feature = "lite")]
            commands::tasks_module::tasks_module_seed_inbox,
            #[cfg(feature = "lite")]
            commands::tasks_module::tasks_module_upsert_bucket,
            #[cfg(feature = "lite")]
            commands::tasks_module::tasks_module_delete_bucket,
            #[cfg(feature = "lite")]
            commands::tasks_module::tasks_module_upsert_task,
            #[cfg(feature = "lite")]
            commands::tasks_module::tasks_module_delete_task,
            #[cfg(feature = "lite")]
            commands::tasks_module::tasks_module_upsert_tag,
            #[cfg(feature = "lite")]
            commands::tasks_module::tasks_module_delete_tag,
            #[cfg(feature = "lite")]
            commands::tasks_module::tasks_module_attach_tag,
            #[cfg(feature = "lite")]
            commands::tasks_module::tasks_module_detach_tag,
            commands::migration::migration_import_legacy,
            commands::local_store::local_store_get,
            commands::local_store::local_store_set,
            commands::local_store::local_store_remove,
            commands::calendar::calendar_google_oauth_start,
            commands::calendar::calendar_google_publish_booking_token,
            commands::calendar::calendar_outlook_oauth_start,
            commands::calendar::calendar_outlook_events_sync,
            commands::calendar::calendar_outlook_changes_sync,
            commands::caldav::calendar_caldav_discover,
            commands::caldav::calendar_caldav_save_credentials,
            commands::caldav::calendar_caldav_delete_credentials,
            commands::caldav::calendar_caldav_events_sync,
            commands::caldav::calendar_ics_save_feed,
            commands::caldav::calendar_ics_delete_feed,
            commands::caldav::calendar_ics_fetch,
            commands::system::open_external_url,
            commands::system::set_confirm_before_quit,
            commands::system::set_keep_in_menu_bar,
            commands::system::print_page,
            commands::mail_app::default_mail_app,
            commands::mail_app::open_default_mail_app,
            commands::window::window_toggle_fullscreen,
            commands::timetracking::tt_list,
            commands::timetracking::tt_upsert_entry,
            commands::timetracking::tt_delete_entry,
            commands::timetracking::tt_upsert_category,
            commands::timetracking::tt_delete_category,
            commands::timetracking::tt_upsert_rule,
            commands::timetracking::tt_delete_rule,
            commands::timetracking::tt_upsert_project,
            commands::timetracking::tt_delete_project,
            commands::timetracking::tt_upsert_focus_session,
            commands::timetracking::tt_get_active_window,
            commands::timetracking::tt_start_tracking,
            commands::timetracking::tt_stop_tracking,
            commands::timetracking::tt_get_tracking_status,
        ])
        .build(tauri::generate_context!())
        .expect("error while building moduo desktop application")
        .run(|app, event| {
            // The confirm-before-quit decision now lives in the menu + window-close
            // handlers above (which run BEFORE the exit request), so this only cleans up
            // once an exit is actually happening — including for exits we can't intercept
            // (dock right-click → Quit, system logout), which go straight to `Exit`.
            match event {
                tauri::RunEvent::Exit => {
                    if let Some(host) = app.try_state::<mail::host::MailHost>() {
                        host.stop();
                    }
                    // ANW-16: no Claude Code run outlives the app, nor its runner key on disk.
                    if let Some(runner) = app.try_state::<commands::di_runner::DiRunnerState>() {
                        runner.kill_all();
                    }
                    // ANW-17: nor a taken-over session.
                    if let Some(term) = app.try_state::<commands::di_terminal::DiTerminalState>() {
                        term.kill_all();
                    }
                }
                // The Dock icon brings a hidden window back (TV-D12).
                #[cfg(target_os = "macos")]
                tauri::RunEvent::Reopen { .. } => show_main_window(app),
                // A `mailto:` link opened while Moduo is the default mail app (AC24).
                #[cfg(target_os = "macos")]
                tauri::RunEvent::Opened { urls } => mail::deeplink::route(
                    app,
                    urls.into_iter().map(|u| u.to_string()).collect(),
                ),
                _ => {}
            }
            // `app` is only read on macOS (Reopen); keep other targets warning-free.
            let _ = app;
        });
}
