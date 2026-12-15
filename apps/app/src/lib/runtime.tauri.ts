/**
 * Tauri desktop implementation of ModuoRuntime.
 *
 * Cloud-first composition (docs/archive/improvement-plan.md Session 2): auth, workspaces and
 * tasks reuse the Supabase-backed web runtime — the exact same code path as
 * the web app. Everything else (notes, email, time-tracking, calendar OAuth,
 * graph) stays on Tauri `invoke()` to the Rust core; those
 * modules have no Supabase path yet.
 *
 * The future free/offline "lite" version re-introduces a local-first runtime
 * behind this same ModuoRuntime interface — that seam is why nothing outside
 * runtime.* may import supabase or invoke() directly for these modules.
 */

import { invoke } from "@tauri-apps/api/core";

import { parseSyncDescriptor } from "../features/calendar/sync";
import { createDesktopGoogleEvents } from "./runtime.tauri.calendar-google";
import { createTauriDiRunner } from "./runtime.tauri.di-runner";
import { createTauriDiTerminal } from "./runtime.tauri.di-terminal";
import { createTauriMailAccounts } from "./runtime.tauri.mail-accounts";
import { createTauriMailCompose } from "./runtime.tauri.mail-compose";
import { createTauriMailEngine } from "./runtime.tauri.mail-engine";
import { createTauriMailSettings } from "./runtime.tauri.mail-settings";
import type {
  ModuoRuntime,
  ProviderChanges,
  RuntimeCapabilities,
  RuntimeSession,
} from "./runtime.types";
import { webRuntime } from "./runtime.web";

// EB-2: Google reads go through calendar-google-web; the keychain only publishes.
const desktopGoogleEvents = createDesktopGoogleEvents({
  // The web runtime's Google read is calendar-google-web's events action.
  fetchEvents: (input) =>
    webRuntime.calendar.fetchExternalEvents({ provider: "google", ...input, syncToken: null }),
  publish: (loginId) => invoke("calendar_google_publish_booking_token", { accountId: loginId }),
});

// ── Cloud session → Rust core ─────────────────────────────────────────────────
// Invoke-backed modules attribute writes via the Rust-side session. Mirror the
// Supabase session into AppState on every auth change (INITIAL_SESSION fires
// on subscribe, covering boot restore).

function pushSessionToRust(session: RuntimeSession | null): void {
  void invoke("auth_set_cloud_session", {
    session: session
      ? {
          accessToken: session.access_token,
          refreshToken: session.refresh_token ?? null,
          expiresAt: session.expires_at ?? null,
          user: { id: session.user.id, email: session.user.email ?? null },
        }
      : null,
  }).catch((error) => {
    console.warn("[runtime.tauri] auth_set_cloud_session failed:", error);
  });
}

webRuntime.auth.onAuthStateChange((_event, session) => pushSessionToRust(session));

// ── Capabilities ──────────────────────────────────────────────────────────────

export const tauriCapabilities: RuntimeCapabilities = {
  isDesktop: true,
  isWeb: false,
  hasEmail: true,
  hasTimeTracking: true,
  hasCalendarOAuth: true,
  // Cloud-first: the local mnemonic vault and offline mode are paused until
  // the lite version lands (Rust commands kept).
  hasLocalMnemonic: false,
  hasOfflineMode: false,
};

// ── Runtime implementation ────────────────────────────────────────────────────

export const tauriRuntime: ModuoRuntime = {
  capabilities: tauriCapabilities,

  // Cloud-first: same Supabase session and queries as the web app. The local
  // vault flows (mnemonic / PIN) return "desktop only" errors from the web
  // implementation — their Rust commands stay registered for the lite version.
  auth: webRuntime.auth,
  workspace: webRuntime.workspace,

  // LEGACY read-only surface: redb reads for the one-time NO-2 import (the
  // Rust write commands retired with the Wave-3 rebuild).
  notes: {
    list(workspaceId) {
      return invoke<any[]>("notes_list", { workspaceId });
    },
    getDocState(workspaceId, noteId) {
      return invoke<any>("notes_get_doc_state", { workspaceId, noteId });
    },
  },

  // Wave-3 Notes rebuild: cloud-first, Supabase-direct — the same code path as
  // web (notes_op_* RPCs + the entities registry). Desktop offline comes from
  // the webview's IndexedDB (NO-2), not redb.
  notesV2: webRuntime.notesV2,

  migration: {
    importLegacy(payload) {
      return invoke<any>("migration_import_legacy", { payload });
    },
  },

  localStore: {
    get(namespace, key) {
      return invoke("local_store_get", { namespace, key });
    },
    set(namespace, key, value) {
      return invoke("local_store_set", { namespace, key, value });
    },
    remove(namespace, key) {
      return invoke("local_store_remove", { namespace, key });
    },
  },

  window: {
    toggleFullscreen() {
      return invoke<boolean>("window_toggle_fullscreen");
    },
    openExternalUrl(url) {
      return invoke<void>("open_external_url", { url });
    },
  },

  timetracking: {
    list(workspaceId) {
      return invoke<any>("tt_list", { workspaceId });
    },
    upsertEntry(entry) {
      return invoke<any>("tt_upsert_entry", { entry });
    },
    deleteEntry(entryId) {
      return invoke<void>("tt_delete_entry", { entryId });
    },
    upsertCategory(category) {
      return invoke<any>("tt_upsert_category", { category });
    },
    deleteCategory(categoryId) {
      return invoke<void>("tt_delete_category", { categoryId });
    },
    upsertRule(rule) {
      return invoke<any>("tt_upsert_rule", { rule });
    },
    deleteRule(ruleId) {
      return invoke<void>("tt_delete_rule", { ruleId });
    },
    upsertProject(project) {
      return invoke<any>("tt_upsert_project", { project });
    },
    deleteProject(projectId) {
      return invoke<void>("tt_delete_project", { projectId });
    },
    upsertFocusSession(session) {
      return invoke<any>("tt_upsert_focus_session", { session });
    },
    getActiveWindow() {
      return invoke<any | null>("tt_get_active_window");
    },
    startTracking(workspaceId) {
      return invoke<void>("tt_start_tracking", { workspaceId });
    },
    stopTracking() {
      return invoke<void>("tt_stop_tracking");
    },
    getTrackingStatus() {
      return invoke<{ isTracking: boolean }>("tt_get_tracking_status");
    },
  },

  email: {
    // The rebuilt engine (MR-8); `MailEngineProvider` gates it until MR-3/MR-5 land.
    engine: createTauriMailEngine(),
    compose: createTauriMailCompose(),
    settings: createTauriMailSettings(),
    // Account lifecycle on the rebuilt engine (connect, purge, depth, sync, server search).
    ...createTauriMailAccounts(),
    // EM-3 cloud tissue methods are Supabase-direct — identical on both platforms.
    listModule: webRuntime.email.listModule,
    listSettings: webRuntime.email.listSettings,
    upsertSetting: webRuntime.email.upsertSetting,
    deleteSetting: webRuntime.email.deleteSetting,
    upsertAccountRef: webRuntime.email.upsertAccountRef,
    removeAccountRef: webRuntime.email.removeAccountRef,
    upsertRef: webRuntime.email.upsertRef,
    snooze: webRuntime.email.snooze,
    unsnooze: webRuntime.email.unsnooze,
    snoozeDue: webRuntime.email.snoozeDue,
    followUp: webRuntime.email.followUp,
    clearFollowUp: webRuntime.email.clearFollowUp,
    followUpDue: webRuntime.email.followUpDue,
    removeRef: webRuntime.email.removeRef,
    linkThread: webRuntime.email.linkThread,
  },

  calendar: {
    // Cloud-first Wave-2 surface: Supabase-direct, same code path as web
    // (calendar_op_* RPCs + the entities registry).
    listModule: webRuntime.calendar.listModule,
    createEvent: webRuntime.calendar.createEvent,
    updateEvent: webRuntime.calendar.updateEvent,
    removeEvent: webRuntime.calendar.removeEvent,
    restoreEvent: webRuntime.calendar.restoreEvent,
    updateOccurrence: webRuntime.calendar.updateOccurrence,
    removeOccurrence: webRuntime.calendar.removeOccurrence,
    restoreOccurrence: webRuntime.calendar.restoreOccurrence,
    upsertAccount: webRuntime.calendar.upsertAccount,
    removeAccount: webRuntime.calendar.removeAccount,
    restoreAccount: webRuntime.calendar.restoreAccount,
    setAccountBusy: webRuntime.calendar.setAccountBusy,
    mirrorEvents: webRuntime.calendar.mirrorEvents,
    setAccountCursor: webRuntime.calendar.setAccountCursor,
    mirrorRemovals: webRuntime.calendar.mirrorRemovals,
    listenLive: webRuntime.calendar.listenLive,
    updateGoogleEvent: webRuntime.calendar.updateGoogleEvent,
    removeGoogleEvent: webRuntime.calendar.removeGoogleEvent,
    updateGoogleSeries: webRuntime.calendar.updateGoogleSeries,
    removeGoogleSeries: webRuntime.calendar.removeGoogleSeries,
    eventContext: webRuntime.calendar.eventContext,
    bookingLink: webRuntime.calendar.bookingLink,
    updateBookingLink: webRuntime.calendar.updateBookingLink,
    bookingHost: webRuntime.calendar.bookingHost,
    createBookingLink: webRuntime.calendar.createBookingLink,
    bookingVideo: webRuntime.calendar.bookingVideo,
    // CALR-19: offers are Supabase-direct too.
    createOffer: webRuntime.calendar.createOffer,
    releaseOffer: webRuntime.calendar.releaseOffer,
    // Outlook connected on the web: desktop sync falls back to it (no keychain token).
    startOutlookConnect: webRuntime.calendar.startOutlookConnect,
    outlookEvents: webRuntime.calendar.outlookEvents,
    disconnectOutlook: webRuntime.calendar.disconnectOutlook,
    // CalDAV kept live for booking links: the server's copy, beside the keychain's.
    liveCalendarIds: webRuntime.calendar.liveCalendarIds,
    storeCaldavPassword: webRuntime.calendar.storeCaldavPassword,
    storeIcsUrl: webRuntime.calendar.storeIcsUrl,
    firstOpenBookingLink: webRuntime.calendar.firstOpenBookingLink,

    // CAL-6b: fetch raw provider events via the OAuth engine so the frontend
    // maps + mirrors them to Supabase (the desktop is the sync writer).
    // CAL-8: caldav/ics ride the basic-auth engine — creds live in the OS
    // keychain, addressed by (serverUrl, username) / the feed id; the raw
    // result is ICS text mapped by ics-mirror.ts instead of mirror.ts.
    async fetchExternalEvents({
      provider,
      externalAccountId,
      timeMin,
      timeMax,
      syncToken,
      cursor,
    }) {
      if (provider === "caldav") {
        // Decode via the canonical parser (one descriptor schema, one owner).
        const desc = parseSyncDescriptor(syncToken);
        if (desc?.kind !== "caldav") {
          throw new Error("caldav_missing_descriptor:reconnect_account");
        }
        const events = await invoke<Record<string, unknown>[]>("calendar_caldav_events_sync", {
          serverUrl: desc.serverUrl,
          username: desc.username,
          calendarUrl: externalAccountId,
          timeMin,
          timeMax,
        });
        return events ?? [];
      }
      if (provider === "ics") {
        const events = await invoke<Record<string, unknown>[]>("calendar_ics_fetch", {
          feedId: externalAccountId,
        });
        return events ?? [];
      }
      if (provider === "google") {
        return desktopGoogleEvents({ externalAccountId, timeMin, timeMax, cursor });
      }
      if (cursor !== undefined) {
        // macro-calendar-change-feed: Graph's delta feed, the same cursor as the web's.
        try {
          return await invoke<ProviderChanges>("calendar_outlook_changes_sync", {
            accountId: externalAccountId,
            timeMin,
            timeMax,
            cursor,
          });
        } catch (err) {
          // A shell older than NATIVE_API 4 has no such command: read the window's list.
          if (!String(err).includes("calendar_outlook_changes_sync not found")) throw err;
        }
      }
      const events = await invoke<Record<string, unknown>[]>("calendar_outlook_events_sync", {
        accountId: externalAccountId,
        timeMin,
        timeMax,
      });
      return events ?? [];
    },
  },

  // Cloud-first: Supabase-direct, same code path as web. The redb-backed
  // tasks_module_* commands stay registered for the lite version.
  tasks: webRuntime.tasks,

  // Cloud-first: the connective-tissue spine is Supabase-direct on both
  // surfaces (entity_links FK'd into the entities registry). Same code path.
  spine: webRuntime.spine,

  // Cloud-first: Chat is Supabase-direct on both surfaces. Same code path as web.
  chat: webRuntime.chat,

  // Cloud-first: Focus runs (TV-F6) are Supabase-direct on both surfaces.
  focus: webRuntime.focus,

  // Cloud-first: ANW's switch is Supabase-direct on both surfaces.
  anw: webRuntime.anw,
  agentAccess: webRuntime.agentAccess,

  // ANW-16: Claude Code on this computer, through the di_runner commands.
  diRunner: createTauriDiRunner(),
  // ANW-17: Take over, `claude --resume` in a pty (the di_terminal commands).
  diTerminal: createTauriDiTerminal(),

  // Cloud-first: Contacts is Supabase-direct on both surfaces (contacts_op_* /
  // companies_op_* RPCs + the entities registry). Same code path as web.
  contacts: webRuntime.contacts,

  // Cloud-first per-user settings. Delegates to the web runtime today; the
  // future offline-lite build can wrap this with a local queue + replay.
  preferences: webRuntime.preferences,

  // Dashboard layout — Supabase-direct (preference-class), identical on both
  // platforms, so the desktop delegates wholesale.
  dashboard: webRuntime.dashboard,

  // Habits — Supabase-direct (preference-class), identical on both platforms,
  // so the desktop delegates wholesale (DB-7).
  habits: webRuntime.habits,
  flags: webRuntime.flags,

  // Attachments — Supabase-direct on both platforms (AT-1).
  attachments: webRuntime.attachments,
};
