import { strToU8 } from "fflate";
import { AlertTriangle, Check, Copy, Download, Loader2, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { customEmojiExportFiles } from "@/features/chat/emoji/export-files";
import { readChatExport, signedFileBytes } from "@/features/chat/export";
import { listMyClients, listMyNoticePauses } from "@/lib/notices/clients";
import { listSavedStatuses, readMyStatus } from "@/lib/statuses/api";
import {
  closeUploadsDb,
  countPendingUploads,
  otherAccountsHaveUploads,
  UPLOADS_DB_NAME,
} from "@/lib/uploads";

import { Button } from "../../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../components/ui/dialog";
import { WaitOrb } from "../../../components/ui/wait-orb";
import { getSyncMeta, type SyncDomain, unsyncedPrefsKeys } from "../../../lib/prefs-sync";
import type { ModuoRuntime } from "../../../lib/runtime";
import { useAuth } from "../../../providers/auth-provider";
import { useWorkspace } from "../../../providers/workspace-provider";
import { allTimeCalendarWindow } from "../../calendar/window";
import { downloadZip } from "../../notes/export";
import { closeNotesDb, countPendingOutbox, type PendingCount } from "../../notes/sync/idb";
import {
  attachmentsManifest,
  buildExportBundle,
  describeSyncStatus,
  type Diagnostics,
  type ExportMeta,
  exportZipName,
  formatDebugInfo,
  isModuoIdbName,
  type ModuleReadResult,
  moduoCacheKeysToClear,
  readTasksExport,
  resetBlockedMessage,
  resetBlockedTitle,
} from "../advanced";
import { SettingsSectionShell } from "./section-shell";

const SYNC_DOMAINS: SyncDomain[] = ["appearance", "focus", "calendar", "email"];

function isDesktop(): boolean {
  return (
    typeof window !== "undefined" &&
    !!(window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__
  );
}

const APP_VERSION: string = (import.meta.env.MODUO_VERSION as string | undefined) ?? "0.0.0";
const APP_BUILD: string = (import.meta.env.MODUO_BUILD as string | undefined) ?? "dev";

/** Most recent *confirmed* cloud-sync timestamp across all domains (the "last
 * sync"). `updatedAt` is stamped on every local write — including ones whose
 * push failed (`dirty: true`) — so only clean (pushed) meta counts here; a
 * pending offline edit must not read as "synced just now". */
function latestSyncAt(): string | null {
  let latest: string | null = null;
  for (const domain of SYNC_DOMAINS) {
    const meta = getSyncMeta(domain);
    if (meta.dirty) continue;
    const at = meta.updatedAt;
    if (at && (!latest || at > latest)) latest = at;
  }
  return latest;
}

/** Gather every module's data best-effort — a failed read becomes a
 * ModuleReadResult error (surfaced in `_errors.json`), never a thrown export. */
async function gatherExport(
  runtime: ModuoRuntime,
  workspaceId: string,
  userId: string | null,
): Promise<ModuleReadResult[]> {
  const read = async (
    module: ModuleReadResult["module"],
    fn: () => Promise<unknown>,
  ): Promise<ModuleReadResult> => {
    try {
      return { module, ok: true, data: await fn() };
    } catch (err) {
      return { module, ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  return Promise.all([
    read("tasks", async () => ({
      ...(await readTasksExport(runtime.tasks, workspaceId, runtime.focus)),
      // Your Time & region and the share switch your time entries follow (TV-D14).
      timeRegion: await runtime.preferences.getTimeRegion().catch(() => null),
    })),
    read("notes", async () => {
      const bundle = await runtime.notesV2.listMeta(workspaceId);
      const ids = bundle.notes.map((n) => n.id);
      const docs = ids.length ? await runtime.notesV2.fetchExportDocs({ workspaceId, ids }) : [];
      const bodyById = new Map(docs.map((d) => [d.id, d.bodyMd]));
      return {
        degraded: bundle.degraded,
        notes: bundle.notes.map((n) => ({ ...n, bodyMd: bodyById.get(n.id) ?? "" })),
      };
    }),
    read("contacts", () => runtime.contacts.list(workspaceId)),
    // An export labelled "everything" must not inherit the calendar page's
    // date window (SCALE-1) — read all of history explicitly.
    read("calendar", () => runtime.calendar.listModule(workspaceId, allTimeCalendarWindow())),
    read("habits", () => runtime.habits.list(workspaceId)),
    read("attachments", async () => {
      const { attachments, truncation } = await runtime.attachments.list(workspaceId);
      return attachmentsManifest(attachments, truncation);
    }),
    // CV-17: your own status and saved statuses (nobody else's).
    read("statuses", async () => ({
      status: userId ? await readMyStatus(userId) : null,
      saved: await listSavedStatuses(),
    })),
    // CV-22: every conversation you can read (the app's own reads, so its read
    // rules), JSON plus a Markdown file per conversation.
    (async (): Promise<ModuleReadResult> => {
      try {
        if (!userId) throw new Error("Sign in to export chat.");
        const c = runtime.chat;
        const chat = await readChatExport(
          {
            listChannels: (ws) => c.listChannels(ws),
            page: (args) => c.page(args),
            chain: (rootId) => c.chain(rootId),
            people: (ws) => c.people(ws),
            // CV-9: each conversation's files, then their bytes through signed links.
            files: c.files ? (args) => c.files!(args) : undefined,
            fileBytes: signedFileBytes((paths, ttl) => runtime.attachments.signedUrls(paths, ttl)),
            // CV-20: the custom emoji you added, as images.
            extraFiles: (ws) =>
              customEmojiExportFiles(
                {
                  list: (id) => c.customEmoji(id),
                  bytes: signedFileBytes((paths, ttl) => c.emojiUrls(paths, ttl)),
                },
                ws,
                userId,
              ),
          },
          workspaceId,
          userId,
        );
        return { module: "chat", ok: true, data: chat.data, files: chat.files };
      } catch (err) {
        return {
          module: "chat",
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    })(),
    // CV-22: your own apps and tabs, and the workspaces whose notices you
    // paused (CV-18), nobody else's.
    read("devices", async () => ({
      devices: userId ? await listMyClients(userId) : [],
      noticePauses: userId ? await listMyNoticePauses(userId) : [],
    })),
    // ANW-14: your own D.I.s with their proposals, questions, leases and wakes.
    read("anw", async () => {
      const anw = runtime.anw;
      if (!anw.exportData || !(await anw.isEnabled(workspaceId))) {
        return { delegated_identities: [] };
      }
      return anw.exportData(workspaceId);
    }),
  ]);
}

export function AdvancedSection() {
  const { runtime, userId } = useAuth();
  const { selectedWorkspace } = useWorkspace();
  const workspaceId = selectedWorkspace?.id ?? null;
  const platform: "web" | "desktop" = isDesktop() ? "desktop" : "web";

  const [exporting, setExporting] = useState(false);

  // Reset-cache confirm + unsynced-notes guard.
  const [resetOpen, setResetOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [pendingNotes, setPendingNotes] = useState<PendingCount>(0);
  const [pendingUploads, setPendingUploads] = useState<PendingCount>(0);

  // Diagnostics.
  const [online, setOnline] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  const [diagPending, setDiagPending] = useState<PendingCount>(0);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [copiedDebug, setCopiedDebug] = useState(false);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    let active = true;
    void countPendingOutbox().then((n) => {
      if (active) setDiagPending(n);
    });
    setLastSyncAt(latestSyncAt());
    return () => {
      active = false;
    };
  }, []);

  const diagnostics: Diagnostics = {
    appVersion: APP_VERSION,
    appBuild: APP_BUILD,
    platform,
    online,
    workspaceId,
    syncStatus: describeSyncStatus({ online, pendingNotes: diagPending }),
    lastSyncAt,
  };

  const handleExport = useCallback(async () => {
    if (!runtime || !workspaceId || exporting) return;
    setExporting(true);
    try {
      const results = await gatherExport(runtime, workspaceId, userId);
      const meta: ExportMeta = {
        workspaceId,
        workspaceName: selectedWorkspace?.name ?? null,
        exportedAt: new Date().toISOString(),
        appVersion: APP_VERSION,
        appBuild: APP_BUILD,
        platform,
      };
      const bundle = buildExportBundle(results, meta);
      const entries: Record<string, Uint8Array> = {};
      for (const [name, contents] of Object.entries(bundle.entries)) {
        entries[name] = typeof contents === "string" ? strToU8(contents) : contents;
      }
      downloadZip(exportZipName(meta), entries);
      const failed = Object.keys(bundle.errors);
      if (failed.length > 0) {
        toast(`Exported — ${failed.length} module(s) skipped (see _errors.json).`);
      } else {
        toast("Workspace data exported.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't export your data.");
    } finally {
      setExporting(false);
    }
  }, [runtime, workspaceId, userId, exporting, selectedWorkspace, platform]);

  const openReset = useCallback(async () => {
    if (checking) return;
    setChecking(true);
    try {
      const [n, u] = await Promise.all([countPendingOutbox(), countPendingUploads(userId ?? null)]);
      setPendingNotes(n);
      setPendingUploads(u);
      setDiagPending(n);
      setResetOpen(true);
    } finally {
      setChecking(false);
    }
  }, [checking, userId]);

  const recheckPending = useCallback(async () => {
    setChecking(true);
    try {
      const [n, u] = await Promise.all([countPendingOutbox(), countPendingUploads(userId ?? null)]);
      setPendingNotes(n);
      setPendingUploads(u);
      setDiagPending(n);
    } finally {
      setChecking(false);
    }
  }, [userId]);

  const performReset = useCallback(async () => {
    if (resetting) return;
    setResetting(true);
    try {
      // Another account's files waiting to upload aren't this person's to lose.
      // Asked before the handles close (the read reopens the store).
      const keepUploads = await otherAccountsHaveUploads(userId ?? null);
      // Clear only Moduo's own on-device caches — the auth session and other
      // apps' keys are left intact; cloud data re-syncs on the reload below.
      // This drops `moduo.appearance` too, with its device-only fields (density, tab
      // style) that never sync: the confirm copy says so. Keep them or keep saying so.
      // A preference change that hasn't reached the account yet stays (509-3): it
      // isn't a cache, and it goes out on the next sync after the reload.
      for (const key of moduoCacheKeysToClear(Object.keys(localStorage), unsyncedPrefsKeys())) {
        localStorage.removeItem(key);
      }
      // Deleting the notes DBs is lossless only with both outboxes empty: the blocked
      // dialog has no reset button at all, so keep it removed there, not disabled.
      await closeNotesDb();
      await closeUploadsDb();
      // The meta/outbox DB is deleted by name always; per-note doc DBs are
      // enumerated via databases() (unsupported on Firefox/older Safari — there
      // only the named DB is dropped, which is harmless since the outbox is
      // already empty and the cloud is the source of truth).
      const list = (await indexedDB.databases?.()) ?? [];
      const names = new Set<string>(["moduo-notes-v2", UPLOADS_DB_NAME]);
      for (const db of list) if (isModuoIdbName(db.name)) names.add(db.name as string);
      if (keepUploads) names.delete(UPLOADS_DB_NAME);
      await Promise.all(
        [...names].map(
          (name) =>
            new Promise<void>((resolve) => {
              const req = indexedDB.deleteDatabase(name);
              req.onsuccess = req.onerror = req.onblocked = () => resolve();
            }),
        ),
      );
      window.location.reload();
    } catch (err) {
      setResetting(false);
      toast.error(err instanceof Error ? err.message : "Couldn't reset the local cache.");
    }
  }, [resetting, userId]);

  const copyDebug = useCallback(async () => {
    await navigator.clipboard.writeText(formatDebugInfo(diagnostics)).catch(() => {});
    setCopiedDebug(true);
    setTimeout(() => setCopiedDebug(false), 2000);
  }, [diagnostics]);

  // "unknown" (the notes or uploads DB couldn't be read) blocks too: it may hold
  // unsynced changes or files that never uploaded.
  const blocked = pendingNotes !== 0 || pendingUploads !== 0;

  return (
    <SettingsSectionShell
      title="Advanced"
      description="Export your data, reset on-device caches, and read app diagnostics."
    >
      {/* Data export */}
      <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-6">
        <div className="flex flex-col gap-1">
          <h3 className="font-display text-base text-foreground">Export workspace data</h3>
          <p className="text-sm text-muted-foreground">
            Download this workspace&apos;s tasks, notes, contacts, calendar events, habits and the
            chat conversations you can read as a single{" "}
            <code className="font-mono text-xs">.zip</code> of JSON files, with each conversation
            also as Markdown. A read-only copy of your own data — nothing is changed or removed.
          </p>
        </div>
        <div>
          <Button
            type="button"
            onClick={() => void handleExport()}
            disabled={exporting || !workspaceId}
          >
            {exporting ? <WaitOrb on="primary" /> : <Download className="size-3.5" aria-hidden />}
            {exporting ? "Preparing…" : "Export data"}
          </Button>
        </div>
      </section>

      {/* Reset local cache */}
      <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-6">
        <div className="flex flex-col gap-1">
          <h3 className="font-display text-base text-foreground">Reset local cache</h3>
          <p className="text-sm text-muted-foreground">
            Clears cached data stored on this device and reloads the app. Your cloud data is safe
            and re-syncs automatically; you stay signed in. Use this if something looks out of date.
          </p>
        </div>
        <div>
          <Button
            type="button"
            variant="outline"
            onClick={() => void openReset()}
            disabled={checking}
          >
            {checking ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
            ) : (
              <RotateCcw className="size-3.5" aria-hidden />
            )}
            Reset local cache…
          </Button>
        </div>
      </section>

      {/* Diagnostics */}
      <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-6">
        <div className="flex flex-col gap-1">
          <h3 className="font-display text-base text-foreground">Diagnostics</h3>
          <p className="text-sm text-muted-foreground">Details useful when reporting an issue.</p>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">Version</dt>
          <dd className="font-mono text-xs text-foreground">
            {diagnostics.appVersion} · {diagnostics.appBuild}
          </dd>
          <dt className="text-muted-foreground">Platform</dt>
          <dd className="text-foreground">{platform === "desktop" ? "Desktop" : "Web"}</dd>
          <dt className="text-muted-foreground">Connection</dt>
          <dd className="text-foreground">{online ? "Online" : "Offline"}</dd>
          <dt className="text-muted-foreground">Sync</dt>
          <dd className="text-foreground">{diagnostics.syncStatus}</dd>
          <dt className="text-muted-foreground">Last sync</dt>
          <dd className="text-foreground">
            {lastSyncAt ? new Date(lastSyncAt).toLocaleString() : "—"}
          </dd>
          <dt className="text-muted-foreground">Workspace</dt>
          <dd className="truncate font-mono text-xs text-foreground">{workspaceId ?? "—"}</dd>
        </dl>
        <div>
          <Button type="button" variant="outline" size="sm" onClick={() => void copyDebug()}>
            {copiedDebug ? (
              <Check className="size-3.5 text-success" aria-hidden />
            ) : (
              <Copy className="size-3.5" aria-hidden />
            )}
            {copiedDebug ? "Copied" : "Copy debug info"}
          </Button>
        </div>
      </section>

      {/* Reset confirm / unsynced-notes guard (DF-5 confirm-first grammar) */}
      <Dialog open={resetOpen} onOpenChange={(open) => !open && !resetting && setResetOpen(false)}>
        <DialogContent className="max-w-sm">
          {blocked ? (
            <>
              <DialogHeader>
                <DialogTitle>{resetBlockedTitle({ pendingNotes, pendingUploads })}</DialogTitle>
                <DialogDescription>
                  {resetBlockedMessage({ pendingNotes, pendingUploads, online })}
                </DialogDescription>
              </DialogHeader>
              <div className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-foreground">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />
                <span>
                  Reset is blocked until every change is synced and every file is uploaded.
                </span>
              </div>
              <DialogFooter>
                <Button variant="outline" size="sm" onClick={() => setResetOpen(false)}>
                  Cancel
                </Button>
                <Button size="sm" onClick={() => void recheckPending()} disabled={checking}>
                  {checking ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null}
                  Re-check
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Reset local cache?</DialogTitle>
                <DialogDescription>
                  This clears cached data on this device and reloads Moduo. Your cloud data is safe
                  and re-syncs automatically, and you&apos;ll stay signed in. Device-only display
                  settings (density and tab style) reset to their defaults. This can&apos;t be
                  undone.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setResetOpen(false)}
                  disabled={resetting}
                >
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => void performReset()}
                  disabled={resetting}
                >
                  {resetting ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null}
                  {resetting ? "Resetting…" : "Reset & reload"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </SettingsSectionShell>
  );
}
