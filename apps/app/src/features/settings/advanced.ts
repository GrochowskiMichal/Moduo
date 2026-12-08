/**
 * Advanced settings — pure logic (DF-19g, AC11).
 *
 * The reset/export/diagnostics *effects* (IndexedDB, localStorage, fflate zip,
 * clipboard) live in the `advanced-section.tsx` component; the shaping and the
 * key/name lists that need proving live here so they can be unit-tested without
 * dragging a component `.tsx` (and its `@/lib/utils` import) into the vitest
 * graph — see docs/gotchas.md, the "unit test must not import a component .tsx"
 * bullet. Nothing in this file touches `window`/`localStorage`/`indexedDB`.
 */

import type { PendingCount } from "../notes/sync/idb";

// ── Data export ──────────────────────────────────────────────────────────────

/** The modules a workspace export gathers (Assumption 6). */
export type ExportModuleKey =
  | "tasks"
  | "notes"
  | "contacts"
  | "calendar"
  | "habits"
  | "attachments"
  /** Your own status and saved statuses (chat v2 CV-17, #31); one for every workspace. */
  | "statuses"
  /** Every conversation you can read, with chains, reactions and files (chat v2 CV-22, #31). */
  | "chat"
  /** Your own apps and tabs (`user_clients`, chat v2 CV-22). */
  | "devices"
  /** Your own Delegated identities and what they hold (ANW-14); empty while ANW is off. */
  | "anw";

/** One module's read outcome — the impure gather wraps every runtime read in a
 * try/catch and reports failures here rather than throwing the whole export. */
export type ModuleReadResult =
  | {
      module: ExportModuleKey;
      ok: true;
      data: unknown;
      /** More files of the module, written under `<module>/` (Markdown, attachments as bytes). */
      files?: Record<string, string | Uint8Array>;
    }
  | { module: ExportModuleKey; ok: false; error: string };

/**
 * The tasks part of an export: the module bundle (tasks carry their handle
 * numbers and, since TV-D9, their status, completion and due date; the
 * bundle's `statuses` are every project's and the workspace default set;
 * since TV-D10 projects carry their fields, and the bundle has `areas`,
 * `sections`, `teams` and `teamMembers`) plus every completion (TV-D8),
 * work session, your own reminders and every Waiting on… entry (TV-D10),
 * your own Focus runs (TV-F6), your templates and the shared ones,
 * with their bodies (TV-D15), your own time entries (TV-D14), and your own
 * agent sessions and import runs (TV-D16),
 * specs/tasks-v3.md §Assumptions #26. Every new tasks table joins here in
 * the block that creates it. A cut read joins the bundle's `truncated` list,
 * never silently.
 */
export async function readTasksExport(
  tasks: {
    list(workspaceId: string): Promise<object>;
    listCompletions(
      workspaceId: string,
    ): Promise<{ completions: unknown[]; truncated: readonly unknown[] }>;
    listSessions(
      workspaceId: string,
    ): Promise<{ sessions: unknown[]; truncated: readonly unknown[] }>;
    listReminders(
      workspaceId: string,
    ): Promise<{ reminders: unknown[]; truncated: readonly unknown[] }>;
    listWaiting(
      workspaceId: string,
    ): Promise<{ waiting: unknown[]; truncated: readonly unknown[] }>;
    /** Your templates and the shared ones, with their bodies (TV-D15). */
    exportTemplates?(
      workspaceId: string,
    ): Promise<{ templates: unknown[]; truncated: readonly unknown[] }>;
    /** Your own time entries, with their days and notes (TV-D14). */
    exportTimeEntries?(
      workspaceId: string,
    ): Promise<{ entries: unknown[]; truncated: readonly unknown[] }>;
    /** Your own agent sessions and import runs (TV-D16). */
    listMyAgentSessions?(
      workspaceId: string,
    ): Promise<{ sessions: unknown[]; truncated: readonly unknown[] }>;
    listImports?(
      workspaceId: string,
    ): Promise<{ imports: unknown[]; truncated: readonly unknown[] }>;
  },
  workspaceId: string,
  /** TV-F6: your own Focus runs in the workspace (nobody reads anyone else's). */
  focus?: {
    listMyRuns(workspaceId: string): Promise<{ runs: unknown[]; truncated: readonly unknown[] }>;
  },
): Promise<Record<string, unknown>> {
  const [
    bundle,
    read,
    sessions,
    reminders,
    waiting,
    runs,
    templates,
    time,
    agentSessions,
    imports,
  ] = await Promise.all([
    tasks.list(workspaceId),
    tasks.listCompletions(workspaceId),
    tasks.listSessions(workspaceId),
    tasks.listReminders(workspaceId),
    tasks.listWaiting(workspaceId),
    focus ? focus.listMyRuns(workspaceId) : Promise.resolve({ runs: [], truncated: [] }),
    tasks.exportTemplates
      ? tasks.exportTemplates(workspaceId)
      : Promise.resolve({ templates: [], truncated: [] }),
    tasks.exportTimeEntries
      ? tasks.exportTimeEntries(workspaceId)
      : Promise.resolve({ entries: [], truncated: [] }),
    tasks.listMyAgentSessions
      ? tasks.listMyAgentSessions(workspaceId)
      : Promise.resolve({ sessions: [], truncated: [] }),
    tasks.listImports
      ? tasks.listImports(workspaceId)
      : Promise.resolve({ imports: [], truncated: [] }),
  ]);
  const cut = (bundle as { truncated?: unknown }).truncated;
  return {
    ...bundle,
    completions: read.completions,
    sessions: sessions.sessions,
    reminders: reminders.reminders,
    waiting: waiting.waiting,
    focusRuns: runs.runs,
    templates: templates.templates,
    timeEntries: time.entries,
    agentSessions: agentSessions.sessions,
    imports: imports.imports,
    truncated: [
      ...(Array.isArray(cut) ? cut : []),
      ...read.truncated,
      ...sessions.truncated,
      ...reminders.truncated,
      ...waiting.truncated,
      ...runs.truncated,
      ...templates.truncated,
      ...time.truncated,
      ...agentSessions.truncated,
      ...imports.truncated,
    ],
  };
}

/** One attachment as the export lists it (AT-1, AT1-8). */
export type AttachmentManifestInput = {
  id: string;
  entityType: string;
  entityId: string;
  uploaderId: string | null;
  fileName: string;
  mime: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  status: string;
  deletedAt: string | null;
  createdAt: string;
};

/**
 * `attachments.json`: a manifest of the workspace's files, not the files
 * themselves (they can be hundreds of megabytes; each opens from its task).
 * Only finished uploads are listed; unfinished ones never held a file. A cut
 * read says so instead of looking complete.
 */
export function attachmentsManifest(
  records: AttachmentManifestInput[],
  truncation: { shown: number; total: number | null } | null,
) {
  const files = records
    .filter((r) => r.status === "ready")
    .map((r) => ({
      id: r.id,
      attached_to: { type: r.entityType, id: r.entityId },
      name: r.fileName,
      type: r.mime,
      size_bytes: r.sizeBytes,
      width: r.width,
      height: r.height,
      added_at: r.createdAt,
      uploaded_by: r.uploaderId,
      in_trash: r.deletedAt !== null,
    }));
  return {
    about:
      "Files attached in this workspace. The files themselves aren't in this export: open the task in Moduo to download one.",
    count: files.length,
    total_bytes: files.reduce((sum, f) => sum + f.size_bytes, 0),
    truncated: truncation ? { shown: truncation.shown, total: truncation.total } : null,
    files,
  };
}

/** Metadata stamped into the export's `_manifest.json`. */
export type ExportMeta = {
  workspaceId: string;
  workspaceName?: string | null;
  /** ISO timestamp — supplied by the caller (pure code stamps no clock). */
  exportedAt: string;
  appVersion: string;
  appBuild: string;
  platform: "web" | "desktop";
};

export type ExportBundle = {
  /** zip-relative filename → text (JSON, Markdown) or bytes. The component encodes text to bytes. */
  entries: Record<string, string | Uint8Array>;
  /** module → error message for any read that failed (mirrors `_errors.json`). */
  errors: Record<string, string>;
};

function stableJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

/**
 * Shape a workspace export from the per-module read results. Every module is
 * accounted for: a successful read becomes `<module>.json`; a failed read lands
 * in the `_errors.json` manifest (never silently dropped, AC11 / edge case).
 * `_manifest.json` always lists all modules with an ok/error status.
 */
export function buildExportBundle(results: ModuleReadResult[], meta: ExportMeta): ExportBundle {
  const entries: Record<string, string | Uint8Array> = {};
  const errors: Record<string, string> = {};
  const modules: Record<string, "ok" | "error"> = {};

  for (const result of results) {
    if (result.ok) {
      modules[result.module] = "ok";
      entries[`${result.module}.json`] = stableJson(result.data);
      for (const [path, contents] of Object.entries(result.files ?? {})) {
        entries[`${result.module}/${path}`] = contents;
      }
    } else {
      modules[result.module] = "error";
      errors[result.module] = result.error;
    }
  }

  entries["_manifest.json"] = stableJson({
    app: "Moduo",
    ...meta,
    modules,
  });

  // Only write the errors file when something actually failed — but never drop
  // a failure silently: if `errors` is non-empty it is always surfaced here.
  if (Object.keys(errors).length > 0) {
    entries["_errors.json"] = stableJson(errors);
  }

  return { entries, errors };
}

/** Safe filename stem for a workspace name (no separators / control chars). */
function safeName(name: string | null | undefined): string {
  const clean = (name || "workspace")
    .replace(/[/\\:*?"<>|]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return clean || "workspace";
}

/** `moduo-<workspace>-<YYYY-MM-DD>.zip`, derived from the export meta. Pure. */
export function exportZipName(meta: ExportMeta): string {
  const date = (meta.exportedAt || "").slice(0, 10) || "export";
  return `moduo-${safeName(meta.workspaceName)}-${date}.zip`;
}

// ── Reset local cache ────────────────────────────────────────────────────────

/** Every on-device Moduo cache key shares this localStorage prefix. */
export const MODUO_CACHE_PREFIX = "moduo.";

/**
 * The localStorage keys a cache reset clears: Moduo's own `moduo.*` caches
 * only. The Supabase auth session (`sb-*-auth-token`) and any non-Moduo keys
 * are deliberately left untouched, so the reset never signs the user out and
 * cloud data re-syncs on the reload that follows. `keep` names keys that hold
 * changes not yet synced (`unsyncedPrefsKeys()`): a cache they are not (509-3).
 */
export function moduoCacheKeysToClear(allKeys: string[], keep: Iterable<string> = []): string[] {
  const kept = new Set(keep);
  return allKeys.filter((key) => key.startsWith(MODUO_CACHE_PREFIX) && !kept.has(key));
}

/**
 * Whether an IndexedDB database name is one of Moduo's own on-device stores:
 * the notes meta/outbox DB (`moduo-notes-v2`), every per-note y-indexeddb doc DB
 * (`moduo:notes-v2:doc:<person>:<ws>:<note>`; `<ws>:<note>` before Track C4)
 * and the upload queue (`moduo-uploads`, AT-2).
 * The reset deletes exactly these; other apps' databases are left alone.
 */
export function isModuoIdbName(name: string | null | undefined): boolean {
  if (!name) return false;
  return (
    name === "moduo-notes-v2" || name.startsWith("moduo:notes-v2:") || name === "moduo-uploads"
  );
}

/** "3 note changes haven't synced to the cloud yet". */
function unsyncedNotesPhrase(n: number): string {
  return `${n} note ${n === 1 ? "change hasn't" : "changes haven't"} synced to the cloud yet`;
}

/** "2 files haven't finished uploading". */
function pendingUploadsPhrase(n: number): string {
  return `${n} ${n === 1 ? "file hasn't" : "files haven't"} finished uploading`;
}

/** The notes database couldn't be read: say so, plus what is known of the files. */
function unreadableNotesMessage(pendingUploads: PendingCount): string {
  const files =
    pendingUploads === "unknown"
      ? " Its files waiting to upload couldn't be read either."
      : pendingUploads > 0
        ? ` ${pendingUploadsPhrase(pendingUploads)} either.`
        : "";
  return `Moduo couldn't read this device's notes, so it can't tell whether a change hasn't synced yet. Resetting now could lose it. Reload Moduo, then re-check.${files}`;
}

/** The upload queue couldn't be read: say so, plus any unsynced note changes. */
function unreadableUploadsMessage(pendingNotes: number): string {
  const notes = pendingNotes > 0 ? ` ${unsyncedNotesPhrase(pendingNotes)} either.` : "";
  return `Moduo couldn't read this device's files waiting to upload, so it can't tell whether one hasn't reached the cloud yet. Resetting now could lose it. Reload Moduo, then re-check.${notes}`;
}

/** The blocked reset dialog's title: what couldn't be checked, or what still waits. */
export function resetBlockedTitle(input: {
  pendingNotes: PendingCount;
  pendingUploads: PendingCount;
}): string {
  const { pendingNotes, pendingUploads } = input;
  if (pendingNotes === "unknown") return "Couldn't check for unsynced notes";
  if (pendingUploads === "unknown") return "Couldn't check for files waiting to upload";
  return pendingNotes > 0 ? "You have unsynced note changes" : "Files are still uploading";
}

/**
 * Why "Reset local cache" is blocked: unsynced note changes and files still
 * waiting to upload (AT-2) live only on this device, so a reset would lose them.
 * Either count is "unknown" when its database couldn't be read (645-3).
 */
export function resetBlockedMessage(input: {
  pendingNotes: PendingCount;
  pendingUploads: PendingCount;
  online: boolean;
}): string {
  const { pendingNotes, pendingUploads, online } = input;
  if (pendingNotes === "unknown") return unreadableNotesMessage(pendingUploads);
  if (pendingUploads === "unknown") return unreadableUploadsMessage(pendingNotes);
  const parts: string[] = [];
  if (pendingNotes > 0) parts.push(unsyncedNotesPhrase(pendingNotes));
  if (pendingUploads > 0) parts.push(pendingUploadsPhrase(pendingUploads));
  const total = pendingNotes + pendingUploads;
  const lead = `${parts.join(", and ")}. Resetting now would lose ${total === 1 ? "it" : "them"}.`;
  const files =
    pendingUploads > 0 ? " A file that can't upload can be retried or dismissed on its task." : "";
  return online
    ? `${lead} Wait for them to finish (notes sync in Notes; files upload on their task), then re-check.${files}`
    : `${lead} Reconnect to the internet so they can finish, then re-check.${files}`;
}

// ── Diagnostics ──────────────────────────────────────────────────────────────

export type Diagnostics = {
  appVersion: string;
  appBuild: string;
  platform: "web" | "desktop";
  online: boolean;
  workspaceId: string | null;
  /** Human sync summary from describeSyncStatus. */
  syncStatus: string;
  /** ISO of the most recent prefs sync, or null when never synced. */
  lastSyncAt: string | null;
};

/**
 * A short human sync summary for the diagnostics readout. Pending (unpushed)
 * note edits are the only local-write lane a user can lose, so they lead the
 * message; otherwise it reflects connectivity.
 */
export function describeSyncStatus(input: { online: boolean; pendingNotes: PendingCount }): string {
  const { online, pendingNotes } = input;
  if (pendingNotes === "unknown") {
    return online ? "Couldn't read notes sync" : "Offline (couldn't read notes sync)";
  }
  if (pendingNotes > 0) {
    const noun = pendingNotes === 1 ? "change" : "changes";
    return online
      ? `Syncing ${pendingNotes} ${noun}…`
      : `${pendingNotes} unsynced ${noun} (offline)`;
  }
  return online ? "Synced" : "Offline";
}

/** The plain-text blob behind "Copy debug info" (version + platform + ids). */
export function formatDebugInfo(d: Diagnostics): string {
  return [
    `Moduo ${d.appVersion} (build ${d.appBuild})`,
    `Platform: ${d.platform}`,
    `Online: ${d.online ? "yes" : "no"}`,
    `Workspace: ${d.workspaceId ?? "—"}`,
    `Sync: ${d.syncStatus}`,
    `Last sync: ${d.lastSyncAt ?? "—"}`,
  ].join("\n");
}
