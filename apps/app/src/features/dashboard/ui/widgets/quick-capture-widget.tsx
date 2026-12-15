// HW-45 — Quick capture (W31, specs/home-widgets.md AC3–AC5): type a task
// into the page's scope without leaving Home. Frames: the studio's `captureW`
// (studio-group4.js). Pure rules: features/dashboard/quick-capture.ts.
//
//   button  under 200 px wide: a round plus and "Capture", which opens the
//           capture bar there (H14), "To <where>" under it when tall enough.
//   field   from 200 px wide: type, Enter adds (Shift+Enter a new line). The
//           bottom line says where it goes, then "Added to <where>" with Undo
//           just after, or "Offline, it syncs later"; the Enter key and send.
//
// No title row at any size (the studio's `noTitle`). It gives up ⌘N to the
// bar (H14): it listens only while the bar's flag is off, as before the bar.
// Nothing takes focus by itself, so the second copy the expanded box draws
// never steals the caret (HW-3).
// Where it goes is HW-6's `captureTarget`: a project's page into the project,
// a client's into their one open project, a tag's page your Inbox tagged, a
// person's page your Inbox. The toast still says "Added to <project>" (HW-6).
// A double Enter makes one task (the DB-5 incident): `busyRef` is synchronous.

import { ArrowUp, Check, CloudOff, CornerDownLeft, Plus } from "lucide-react";
import { type ReactNode, type Ref, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { useOnline } from "@/components/app/bar/new/use-online";
import { onCreateNew } from "@/components/app/create-events";
import { attachTag } from "@/features/tags/store";
import { undoCapture } from "@/features/tasks/capture/capture-create";
import { endPosition, makeTask } from "@/features/tasks/helpers";
import type { Bucket, Task } from "@/features/tasks/model";
import { useFlag } from "@/hooks/use-flag";
import { dispatchOpenCapture } from "@/lib/capture-open";
import { getRuntime } from "@/lib/runtime";
import type { ModuoRuntime } from "@/lib/runtime.types";
import { captureTaskToStore } from "@/lib/sync/capture";
import { findWorkspaceStore, type WorkspaceStore } from "@/lib/sync/store";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";

import {
  requestDashboardDataRefresh,
  useDashboardSource,
} from "../../context/dashboard-data-context";
import { usePageScope } from "../../context/page-scope";
import { type CaptureTarget, captureTarget, type KnownScope } from "../../engine/page-scope";
import { FaceTile } from "../../faces/face-tile";
import { Keep, ROW_FOCUS_RING, tilePadding, useTileBox } from "../../kit";
import { ONE_STEP } from "../../kit/keys";
import {
  BUTTON_WHERE_MIN_H,
  capturedLine,
  captureLayout,
  captureRequest,
  captureToLine,
  captureWhere,
  ENTER_KEY_MIN_W,
} from "../../quick-capture";
import type { WidgetComponentProps } from "../../registry/types";
import { ProjectDot } from "./focus-parts";

/** How long "Added to <where>" with Undo stays under the field (ms). */
const ADDED_MS = 8000;

/** What the field's bottom line says just after a capture. */
export interface CaptureAdded {
  where: string;
  /** Takes the task back; null when it can't (it waits on this device to sync). */
  undo: (() => void) | null;
}

export interface QuickCaptureBodyProps {
  canWrite: boolean;
  online: boolean;
  target: CaptureTarget | null;
  /** The scope's project colour, for its dot. */
  color?: string | null;
  text: string;
  onText: (text: string) => void;
  onSubmit: () => void;
  added: CaptureAdded | null;
  /** The button's press: open the capture bar there. */
  onOpenBar: () => void;
  /** The field's textarea (the live tile focuses it only on ⌘N with the bar off). */
  inputRef?: Ref<HTMLTextAreaElement>;
}

/** Quick capture's tile, drawn from its state: pure, for stories and tests. */
export function QuickCaptureBody(props: QuickCaptureBodyProps) {
  const box = useTileBox();
  return (
    <FaceTile>
      {captureLayout(box) === "button" ? <CaptureButton {...props} /> : <CaptureField {...props} />}
    </FaceTile>
  );
}

/** Under 200 px wide: one button that opens the capture bar (H14). */
function CaptureButton({ canWrite, target, onOpenBar }: QuickCaptureBodyProps) {
  const box = useTileBox();
  const innerH = box.height - tilePadding(box) * 2;
  const inner = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "grid size-10 shrink-0 place-items-center rounded-full",
          canWrite ? "bg-foreground text-background" : "bg-muted text-subtle-foreground",
        )}
      >
        <Plus className="size-4.5" strokeWidth={2.2} />
      </span>
      <span
        className={cn(
          "text-base whitespace-nowrap",
          canWrite ? "font-semibold text-foreground" : "text-subtle-foreground",
        )}
      >
        <Keep>{canWrite ? "Capture" : "View only"}</Keep>
      </span>
      {canWrite && innerH >= BUTTON_WHERE_MIN_H ? (
        <span className="max-w-full truncate text-xs text-subtle-foreground">
          {captureToLine(target)}
        </span>
      ) : null}
    </>
  );
  const shape =
    "flex min-h-0 flex-1 flex-col items-center justify-center gap-2 rounded-md text-center";
  if (!canWrite) return <div className={shape}>{inner}</div>;
  return (
    <button
      type="button"
      {...ONE_STEP}
      aria-label={`Capture a task, ${captureToLine(target).replace(/^To /, "to ")}`}
      onClick={onOpenBar}
      className={cn(shape, "hover:bg-state-hover", ROW_FOCUS_RING)}
    >
      {inner}
    </button>
  );
}

/** From 200 px wide: the field; Enter adds. */
function CaptureField({
  canWrite,
  online,
  target,
  color,
  text,
  onText,
  onSubmit,
  added,
  inputRef,
}: QuickCaptureBodyProps) {
  const box = useTileBox();
  const innerW = box.width - tilePadding(box) * 2;
  const typed = text.trim() !== "";
  return (
    // A label: a click anywhere in the well is the field's, never the tile's.
    <label
      className={cn(
        "flex min-h-0 flex-1 cursor-text flex-col justify-between gap-2 rounded-md border pt-2.5 pr-2.5 pb-2 pl-3",
        canWrite
          ? cn("border-border has-[textarea:focus]:border-ring", typed && "border-muted-foreground")
          : "cursor-default border-border bg-foreground/3",
      )}
    >
      <textarea
        ref={inputRef}
        value={text}
        readOnly={!canWrite}
        tabIndex={canWrite ? undefined : -1}
        aria-label="Capture a task"
        aria-readonly={canWrite ? undefined : true}
        placeholder={canWrite ? "Capture a task" : "View only"}
        onChange={(e) => onText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          onSubmit();
        }}
        className="min-h-0 w-full flex-1 resize-none bg-transparent font-sans text-base leading-5 text-foreground outline-none placeholder:text-subtle-foreground"
      />
      <div className="flex h-6.5 shrink-0 items-center gap-2">
        <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden text-xs">
          <FieldLine
            canWrite={canWrite}
            online={online}
            target={target}
            color={color}
            added={added}
          />
        </span>
        {canWrite ? (
          <span className="flex shrink-0 items-center gap-1.5">
            {innerW >= ENTER_KEY_MIN_W ? (
              <span
                aria-hidden="true"
                className="grid h-5 w-5.5 place-items-center rounded-sm border border-border text-subtle-foreground"
              >
                <CornerDownLeft className="size-3" />
              </span>
            ) : null}
            <button
              type="button"
              aria-label={`Add to ${captureWhere(target)}`}
              disabled={!typed}
              onClick={onSubmit}
              className={cn(
                "grid size-6.5 place-items-center rounded-full",
                typed ? "bg-foreground text-background" : "bg-muted text-foreground",
                ROW_FOCUS_RING,
              )}
            >
              <ArrowUp className="size-3.5" aria-hidden />
            </button>
          </span>
        ) : null}
      </div>
    </label>
  );
}

/** The bottom line: just added with Undo, offline, view only, else where it goes. */
function FieldLine({
  canWrite,
  online,
  target,
  color,
  added,
}: Pick<QuickCaptureBodyProps, "canWrite" | "online" | "target" | "color" | "added">): ReactNode {
  if (!canWrite)
    return <span className="truncate text-subtle-foreground">You can look, not add</span>;
  if (added) {
    return (
      <>
        <span className="flex min-w-0 items-center gap-1.5 text-foreground">
          <Check className="size-3 shrink-0 text-success" aria-hidden />
          <span className="truncate">Added to {added.where}</span>
        </span>
        {added.undo ? (
          <button
            type="button"
            onClick={added.undo}
            className={cn(
              "shrink-0 rounded-sm text-muted-foreground underline underline-offset-2",
              ROW_FOCUS_RING,
            )}
          >
            <Keep>Undo</Keep>
          </button>
        ) : null}
      </>
    );
  }
  if (!online) {
    return (
      <span className="flex min-w-0 items-center gap-1.5 text-subtle-foreground">
        <CloudOff className="size-3.5 shrink-0" aria-hidden />
        <span className="truncate">Offline, it syncs later</span>
      </span>
    );
  }
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-subtle-foreground">
      {target?.bucketId ? <ProjectDot color={color ?? null} /> : null}
      <span className="truncate">{captureToLine(target)}</span>
    </span>
  );
}

// ── The live tile ─────────────────────────────────────────────────────────────

interface CaptureWho {
  runtime: ModuoRuntime;
  workspaceId: string;
  userId: string | null;
}

/**
 * Write one captured task where the page's scope says (HW-6), through the
 * shared store when there is one (TV-D11a: the end of the Inbox it holds,
 * shown on every widget at once, kept on the device while offline).
 */
async function writeCapture(
  { runtime, workspaceId, userId }: CaptureWho,
  scope: KnownScope | null,
  buckets: readonly Bucket[],
  title: string,
): Promise<{
  to: CaptureTarget | null;
  queued: boolean;
  saved: Task | null;
  store: WorkspaceStore | null;
}> {
  const store = findWorkspaceStore(runtime, workspaceId);
  // The projects as the store holds them once loaded: a scoped page holds the
  // store (usePageScopes) even when no widget reads tasks, so the source may be empty.
  if (store) await store.whenLoaded();
  let to = captureTarget(scope, store?.getSnapshot().bundle.buckets ?? buckets);
  let queued = false;
  let saved: Task | null;
  let taskId: string | null;
  if (store) {
    const res = await captureTaskToStore(store, { title }, { bucketId: to?.bucketId ?? undefined });
    queued = res.queued;
    taskId = res.taskId;
    saved = res.saved;
    // The project wasn't there after all: it went to the Inbox, and says so.
    if (to?.bucketId && res.bucketId !== to.bucketId) to = null;
  } else {
    const bucketId = to?.bucketId ?? (await runtime.tasks.seedInbox(workspaceId)).id;
    saved = await runtime.tasks.upsertTask(
      makeTask({ workspaceId, bucketId, title, position: endPosition([]) }),
    );
    taskId = saved?.id ?? null;
  }
  // A tag's page: the task carries the tag (the tag store says itself if it
  // fails). Not while the task waits to sync: the server doesn't have it yet.
  if (to?.tagId && taskId && !queued) {
    attachTag({ runtime, workspaceId, userId }, { entityType: "task", entityId: taskId }, to.tagId);
  }
  return { to, queued, saved, store };
}

/**
 * The button's press: the capture bar at the page's project (or with its tag),
 * read from the store once it has loaded, so a press while it loads still
 * files where the page says.
 */
async function openBar(
  scope: KnownScope | null,
  buckets: readonly Bucket[],
  workspaceId: string | null,
): Promise<void> {
  const runtime = getRuntime();
  const store = runtime && workspaceId ? findWorkspaceStore(runtime, workspaceId) : null;
  if (scope && store) await store.whenLoaded();
  dispatchOpenCapture(
    captureRequest(captureTarget(scope, store?.getSnapshot().bundle.buckets ?? buckets)),
  );
}

/** The Home tile: the page's scope, the write and its Undo. */
export function QuickCaptureWidget({ canWrite }: WidgetComponentProps) {
  const workspaceId = useDashboardSource("workspaceId");
  const { userId } = useAuth();
  const online = useOnline();
  // Where a capture goes on this page (HW-6): the scope's project or tag, else the Inbox.
  const { scope } = usePageScope();
  const buckets = useDashboardSource("tasks").data.buckets;
  const target = captureTarget(scope, buckets);
  const color = target?.bucketId
    ? (buckets.find((b) => b.id === target.bucketId)?.color ?? null)
    : null;
  const [text, setText] = useState("");
  const [added, setAdded] = useState<CaptureAdded | null>(null);
  // A synchronous guard: `busy` state can't block a rapid double Enter (both
  // reads see false before the first commit), which would make two tasks.
  const busyRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // ⌘N belongs to the bar (H14). Only while the bar is off (its flag) does
  // Home's ⌘N or "+ New" still land in the field, as before the bar. Never on
  // mount: the expanded box's copy must not take the caret.
  const bar = useFlag("search-and-new");
  useEffect(() => (bar ? undefined : onCreateNew(() => inputRef.current?.focus())), [bar]);

  // "Added to …" goes after a while, or as soon as the next words come.
  useEffect(() => {
    if (!added) return;
    const id = window.setTimeout(() => setAdded(null), ADDED_MS);
    return () => window.clearTimeout(id);
  }, [added]);

  const onText = (next: string) => {
    setText(next);
    if (next.trim()) setAdded(null);
  };

  const submit = async () => {
    const title = text.trim();
    const runtime = getRuntime();
    if (!title || !canWrite || !workspaceId || !runtime || busyRef.current) return;
    busyRef.current = true;
    try {
      const { to, queued, saved, store } = await writeCapture(
        { runtime, workspaceId, userId },
        scope,
        buckets,
        title,
      );
      // Words typed while it saved stay: only the captured words go.
      setText((now) => (now.trim() === title ? "" : now));
      requestDashboardDataRefresh();
      toast(capturedLine(to, queued));
      // Waiting on this device: the line says Offline, and there's nothing to take back yet.
      if (queued) return;
      const made = saved;
      setAdded({
        where: captureWhere(to),
        undo: made
          ? () => {
              setAdded(null);
              // Undo's own button goes: the caret goes back to the field.
              inputRef.current?.focus();
              void undoCapture({ runtime, userId, store }, workspaceId, [made]).then(
                ({ error }) => {
                  if (error) toast.error("Couldn't undo that. Delete it from the list.");
                  requestDashboardDataRefresh();
                },
              );
            }
          : null,
      });
    } catch {
      toast.error("Couldn't capture that.");
    } finally {
      busyRef.current = false;
    }
  };

  return (
    <QuickCaptureBody
      canWrite={canWrite}
      online={online}
      target={target}
      color={color}
      text={text}
      onText={onText}
      onSubmit={() => void submit()}
      added={added}
      onOpenBar={() => void openBar(scope, buckets, workspaceId)}
      inputRef={inputRef}
    />
  );
}
