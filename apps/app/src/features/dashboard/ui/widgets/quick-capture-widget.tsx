// DB-6 — "Quick capture" widget (the connective-tissue widget). A text box that
// drops a task into the Inbox without leaving Home. Writes are gated by `canWrite`
// (a "view" member sees a disabled box). Refreshes the shared data so a Tasks
// widget on the same board updates immediately.
// HW-6: on a scoped page it captures into the scope (H6 b; `captureTarget`):
// a project's page into the project, a client's into their one open project,
// a tag's page tagged. Its own block (W31) redraws it.

import { ArrowUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { onCreateNew } from "@/components/app/create-events";
import { Textarea } from "@/components/ui/textarea";
import { attachTag } from "@/features/tags/store";
import { endPosition, makeTask } from "@/features/tasks/helpers";
import { getRuntime } from "@/lib/runtime";
import { captureTaskToStore } from "@/lib/sync/capture";
import { findWorkspaceStore } from "@/lib/sync/store";
import { useAuth } from "@/providers/auth-provider";

import {
  requestDashboardDataRefresh,
  useDashboardSource,
} from "../../context/dashboard-data-context";
import { usePageScope } from "../../context/page-scope";
import { type CaptureTarget, captureTarget } from "../../engine/page-scope";
import type { WidgetComponentProps } from "../../registry/types";

export function QuickCaptureWidget({ canWrite }: WidgetComponentProps) {
  const workspaceId = useDashboardSource("workspaceId");
  const { userId } = useAuth();
  // Where a capture goes on this page (HW-6): the scope's project or tag, else the Inbox.
  const { scope } = usePageScope();
  const buckets = useDashboardSource("tasks").data.buckets;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  // A synchronous guard — `busy` state can't block a rapid double-Enter (both
  // reads see `false` before the first setBusy commits), which would double-create.
  const busyRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // ⌘N / global "+" on Home focuses the capture box (Home's create surface).
  // Only mounted when this widget is on the active board, so a global "+"
  // elsewhere never reaches it. A disabled (view-only) box simply won't focus.
  useEffect(() => onCreateNew(() => inputRef.current?.focus()), []);

  const submit = async () => {
    const title = text.trim();
    const runtime = getRuntime();
    if (!title || !canWrite || !workspaceId || !runtime || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      // Through the shared store (TV-D11a): the end of the Inbox it holds, shown
      // on every widget at once, and kept on the device while offline.
      const store = findWorkspaceStore(runtime, workspaceId);
      // The projects as the store holds them once loaded: a scoped page holds the
      // store (usePageScopes) even when no widget reads tasks, so the source may be empty.
      if (store) await store.whenLoaded();
      let target = captureTarget(scope, store?.getSnapshot().bundle.buckets ?? buckets);
      let queued = false;
      let taskId: string | null = null;
      if (store) {
        const res = await captureTaskToStore(
          store,
          { title },
          { bucketId: target?.bucketId ?? undefined },
        );
        queued = res.queued;
        taskId = res.taskId;
        // The project wasn't there after all: it went to the Inbox, and says so.
        if (target?.bucketId && res.bucketId !== target.bucketId) target = null;
      } else {
        const bucketId = target?.bucketId ?? (await runtime.tasks.seedInbox(workspaceId)).id;
        const saved = await runtime.tasks.upsertTask(
          makeTask({ workspaceId, bucketId, title, position: endPosition([]) }),
        );
        taskId = saved?.id ?? null;
      }
      // A tag's page: the task carries the tag (the tag store says itself if it
      // fails). Not while the task waits to sync: the server doesn't have it yet.
      if (target?.tagId && taskId && !queued) {
        attachTag(
          { runtime, workspaceId, userId },
          { entityType: "task", entityId: taskId },
          target.tagId,
        );
      }
      setText("");
      requestDashboardDataRefresh();
      toast(capturedLine(target, queued));
    } catch {
      toast.error("Couldn't capture that.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full flex-col justify-center gap-2 p-3">
      <div className="relative">
        {/* The field primitive (MOD-160): its well and its focus edge, as everywhere. */}
        <Textarea
          ref={inputRef}
          value={text}
          disabled={!canWrite}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
          placeholder={canWrite ? "Capture a task…" : "View only"}
          rows={2}
          className="min-h-0 resize-none px-2.5 py-2 text-sm"
        />
        {canWrite && text.trim() ? (
          <button
            type="button"
            onClick={() => void submit()}
            disabled={busy}
            aria-label="Add to Inbox"
            className="absolute bottom-1.5 right-1.5 grid size-icon-lg place-items-center rounded-md bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          >
            <ArrowUp className="size-icon-sm" aria-hidden />
          </button>
        ) : null}
      </div>
      <p className="px-0.5 text-2xs text-muted-foreground">
        Enter to add · Shift+Enter for a new line
      </p>
    </div>
  );
}

/** The toast after a capture: where it went, and a tag an offline capture couldn't carry. */
function capturedLine(target: CaptureTarget | null, queued: boolean): string {
  const where = target?.bucketId ? target.label : "Inbox";
  if (!queued) return `Added to ${where}`;
  return target?.tagId
    ? `Waiting to sync, ${where}, without the ${target.label} tag`
    : `Waiting to sync, ${where}`;
}
