// Calendar sync — the sync WRITER loop. Fetches each connected account's raw
// provider events, maps them, and pushes them through the mirror op. Google reads
// go through calendar-google-web on both surfaces (EB-2). Desktop reads Outlook,
// CalDAV and ICS from the OS keychain; web reads Outlook through the stored
// refresh token and skips CalDAV and ICS (those credentials stay on the desktop).
// Runs on the calendar page: mount + tab-wake + every 15 min + manual refresh.

import { useCallback, useEffect, useRef } from "react";

import { readProviderChanges } from "../../../lib/provider-changes";
import type { ModuoRuntime, ProviderFetch } from "../../../lib/runtime.types";
import { registerPoll } from "../../../lib/sync/conductor/leader";
import type { CalendarAccountModel, CalendarEventModel, CalendarMirrorEventInput } from "../events";
import {
  deletedExternalIds,
  mapProviderEvents,
  type MirroredRef,
  type MirrorKeep,
  type RawProviderEvent,
  type SnapshotScope,
  unloadedRemovals,
  unreadableIds,
} from "../mirror";
import type { SyncableProvider } from "../sync";
import { isIcsProvider, isSyncableProvider, syncWindow } from "../sync";

const SYNC_INTERVAL_MS = 15 * 60 * 1000;

/**
 * After a run where an account failed, try again sooner than the 15-minute
 * tick, quietly: a blip (offline, a 5xx, a token being renewed) heals before
 * anyone sees it. The status rule in sync-status.ts stays silent meanwhile.
 */
export const RETRY_DELAYS_MS = [60_000, 3 * 60_000, 10 * 60_000] as const;

/** The desktop engine's answer when a login's sign-in was revoked: reconnect, not retry. */
export function isRevokedSignIn(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return msg.includes("_calendar_reauth");
}

/**
 * True when a sync failed only because THIS machine doesn't hold the account's
 * CalDAV/ICS credentials (they're per-machine, keychain-side) — not a real
 * error. The Rust engine tags these; the tauri descriptor guard uses the same
 * `missing_descriptor` sentinel.
 */
function isLocalCredentialAbsence(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return (
    msg.includes("caldav_missing_credentials") ||
    msg.includes("caldav_missing_descriptor") ||
    msg.includes("ics_feed_missing") ||
    msg.includes("web_provider_sync_skipped")
  );
}

function isMissingOutlookKeychain(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return (
    msg.includes("outlook_calendar_missing_tokens") ||
    msg.includes("outlook_calendar_missing_access_token")
  );
}

type SyncRange = { timeMin: string; timeMax: string };

/**
 * One account's raw events. An Outlook login connected on the web has its token
 * in Supabase, not this machine's keychain: read it from there instead of
 * marking the shared account as broken.
 */
async function fetchAccountEvents(
  runtime: ModuoRuntime,
  acc: CalendarAccountModel,
  { timeMin, timeMax }: SyncRange,
): Promise<ProviderFetch> {
  const provider = acc.provider as SyncableProvider;
  const cursor = acc.providerCursor ?? null;
  try {
    return await runtime.calendar.fetchExternalEvents({
      provider,
      externalAccountId: acc.externalId,
      timeMin,
      timeMax,
      syncToken: acc.syncToken ?? null,
      cursor,
    });
  } catch (err) {
    const fallback = { externalAccountId: acc.externalId, timeMin, timeMax, cursor };
    if (
      provider === "microsoft" &&
      isMissingOutlookKeychain(err) &&
      runtime.calendar.outlookEvents
    ) {
      return await runtime.calendar.outlookEvents(fallback);
    }
    throw err;
  }
}

/** What one sync writes: the events, the tombstones, and the cursor to store after. */
type MirrorPlan = {
  events: CalendarMirrorEventInput[];
  deletedExternalIds: string[];
  /** Reported gone but not loaded: removed on their own calendar by the op. */
  unloaded: { calendarId: string; id: string }[];
  /** undefined: nothing to store (a bare list carries no cursor). */
  cursor: string | null | undefined;
};

/**
 * Map an answer and work out what it deletes (macro-calendar-change-feed): a
 * change feed deletes what the provider reports and what its scopes enumerated
 * without; a bare list is a full snapshot of the sync window and deletes only
 * inside it. Nothing the mapper couldn't read is ever deleted.
 */
async function planMirror(
  provider: SyncableProvider,
  fetched: ProviderFetch,
  mirrored: MirroredRef[],
  range: SyncRange,
): Promise<MirrorPlan> {
  const changes = Array.isArray(fetched) ? null : readProviderChanges(fetched);
  if (!Array.isArray(fetched) && !changes) throw new Error("calendar_unreadable_answer");
  const raws = changes ? changes.events : (fetched as RawProviderEvent[]);
  const scopes: SnapshotScope[] = changes ? changes.scopes : [{ calendarId: null, ...range }];
  let events: CalendarMirrorEventInput[];
  let keep: MirrorKeep;
  if (isIcsProvider(provider)) {
    // CalDAV/ICS raws are ICS text; ical.js loads lazily (desktop-only
    // path) so the web bundle never carries the parser.
    const snapshot = (await import("../ics-mirror")).mapIcsSnapshot(raws, range);
    events = snapshot.events;
    keep = snapshot.keep;
    // A resource that didn't parse hides its events: infer nothing this time.
    if (!snapshot.complete) scopes.length = 0;
  } else {
    events = mapProviderEvents(provider, raws);
    keep = { ids: unreadableIds(raws, events), series: new Set() };
  }
  return {
    events,
    deletedExternalIds: deletedExternalIds({
      mirrored,
      present: events,
      removed: changes?.removed ?? [],
      scopes,
      keep,
    }),
    unloaded: unloadedRemovals({ mirrored, present: events, removed: changes?.removed ?? [] }),
    cursor: changes ? changes.cursor : undefined,
  };
}

/** Sync one account: fetch, mirror, stamp it. One account's failure never wedges the others. */
async function syncAccount(
  runtime: ModuoRuntime,
  workspaceId: string,
  acc: CalendarAccountModel,
  events: CalendarEventModel[],
  range: SyncRange,
): Promise<"changed" | "same" | "failed" | "skipped"> {
  const provider = acc.provider as SyncableProvider;
  try {
    const fetched = await fetchAccountEvents(runtime, acc, range);
    // `events` spans the loaded −12/+24 months, the fetch far less: planMirror
    // deletes only what the provider reports or a snapshot scope enumerated
    // without, never what merely fell outside the fetch.
    const mirrored = events.filter((e) => e.sourceAccountId === acc.id && e.externalEventId);
    const plan = await planMirror(provider, fetched, mirrored, range);
    const res = await runtime.calendar.mirrorEvents({
      workspaceId,
      accountId: acc.id,
      events: plan.events,
      deletedExternalIds: plan.deletedExternalIds,
    });
    // Removals the loaded list doesn't hold; if they can't be written, keep the
    // old cursor so the next sync reports them again.
    let removalsWritten = true;
    if (plan.unloaded.length > 0) {
      removalsWritten = await (
        runtime.calendar.mirrorRemovals?.({
          workspaceId,
          accountId: acc.id,
          removals: plan.unloaded,
        }) ?? Promise.reject(new Error("no_mirror_removals"))
      )
        .then(() => true)
        .catch((err: unknown) => {
          console.warn("[calendar-sync] removals", provider, err);
          return false;
        });
    }
    // The cursor only after its mirror: a failed write replays the same changes.
    if (
      removalsWritten &&
      plan.cursor !== undefined &&
      plan.cursor !== (acc.providerCursor ?? null)
    ) {
      await runtime.calendar
        .setAccountCursor?.({ workspaceId, accountId: acc.id, cursor: plan.cursor })
        // A database without the column: the next sync takes a full snapshot again.
        .catch((err: unknown) => console.warn("[calendar-sync] cursor", provider, err));
    }
    await runtime.calendar.upsertAccount({
      workspaceId,
      provider,
      externalId: acc.externalId,
      displayLabel: acc.displayLabel,
      color: acc.color,
      status: "ok",
      lastSyncAt: new Date().toISOString(),
    });
    return res.upserted > 0 || res.removed > 0 ? "changed" : "same";
  } catch (err) {
    console.warn("[calendar-sync]", provider, err);
    // A CalDAV/ICS account's credentials live only in the connecting
    // machine's keychain. On a SECOND desktop (or a teammate's) that
    // machine simply doesn't hold them — that is not the account's fault,
    // so DON'T flip the shared row to `error` (it would flap Reconnect for
    // everyone every ≤15 min as the owning machine flips it back). Only a
    // real sync failure on a machine that HAS the creds flips status.
    if (isLocalCredentialAbsence(err)) return "skipped";
    const revoked = isRevokedSignIn(err);
    // An 'error' upsert only updates the caller's live row and never
    // creates one, so a stale list can't clone or revive accounts. It
    // keeps lastSyncAt, which is what keeps a short failure quiet.
    await runtime.calendar
      .upsertAccount({
        workspaceId,
        provider,
        externalId: acc.externalId,
        displayLabel: acc.displayLabel,
        color: acc.color,
        status: revoked ? "reauth" : "error",
        lastSyncAt: acc.lastSyncAt,
      })
      .catch(() => {});
    // A revoked sign-in waits for Reconnect: retrying can't fix it.
    return revoked ? "skipped" : "failed";
  }
}

/** After a failed run, the next quiet try (RETRY_DELAYS_MS); a clean run resets the ladder. */
function scheduleRetry(
  retry: { timer: number | undefined; attempt: number },
  failed: boolean,
  run: () => void,
): void {
  if (!failed) {
    retry.attempt = 0;
    return;
  }
  if (retry.attempt >= RETRY_DELAYS_MS.length) return;
  retry.timer = window.setTimeout(run, RETRY_DELAYS_MS[retry.attempt]);
  retry.attempt += 1;
}

export function useCalendarSync(opts: {
  runtime: ModuoRuntime | null;
  workspaceId: string;
  accounts: CalendarAccountModel[];
  /** The currently-mirrored events: a snapshot infers deletions among them, inside its scopes. */
  events: CalendarEventModel[];
  /** Web syncs Google and Outlook. Other providers throw and are left untouched. */
  enabled: boolean;
  /** Reload the module bundle after a sync actually changed rows. */
  onSynced: () => void;
}): { syncNow: () => Promise<void> } {
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const runningRef = useRef(false);
  const retryRef = useRef<{ timer: number | undefined; attempt: number }>({
    timer: undefined,
    attempt: 0,
  });

  /** One sync of this workspace's accounts; true when it changed rows. */
  const runSync = useCallback(async (): Promise<boolean> => {
    const { runtime, workspaceId, accounts, events, enabled } = optsRef.current;
    if (!enabled || !runtime || !workspaceId || runningRef.current) return false;
    const syncable = accounts.filter((a) => isSyncableProvider(a.provider) && !a.deletedAt);
    if (syncable.length === 0) return false;
    runningRef.current = true;
    window.clearTimeout(retryRef.current.timer);
    const range = syncWindow(new Date());
    let changed = false;
    let failed = false;
    try {
      for (const acc of syncable) {
        const outcome = await syncAccount(runtime, workspaceId, acc, events, range);
        if (outcome === "changed") changed = true;
        if (outcome === "failed") failed = true;
      }
    } finally {
      runningRef.current = false;
    }
    scheduleRetry(retryRef.current, failed, () => {
      void runSync().then((again) => {
        if (again) optsRef.current.onSynced();
      });
    });
    return changed;
  }, []);

  const syncNow = useCallback(async () => {
    if (await runSync()) optsRef.current.onSynced();
  }, [runSync]);

  const accountKey = opts.accounts
    .filter((account) => !account.deletedAt)
    .map((account) => account.externalId)
    .sort()
    .join("|");

  useEffect(() => {
    if (!opts.enabled) return;
    // accountKey is the trigger: a calendar that just appeared must sync now,
    // not on the next 15-minute tick. syncNow itself reads the live list.
    void accountKey;
    void syncNow();
    // One tab per person syncs on the clock, while it shows, and on a return
    // (DP-2).
    // The workspace's accounts: every tab on it reloads when a sync changed rows.
    const stopPoll = registerPoll(
      {
        key: `calendar-sync:${opts.workspaceId}`,
        everyMs: SYNC_INTERVAL_MS,
        wait: true,
        read: runSync,
      },
      (changed) => {
        if (changed) optsRef.current.onSynced();
      },
    );
    return () => {
      stopPoll();
      window.clearTimeout(retryRef.current.timer);
    };
  }, [opts.enabled, opts.workspaceId, syncNow, runSync, accountKey]);

  return { syncNow };
}
