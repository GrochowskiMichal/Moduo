// HW-25 — W50 Catch up (specs/home-widgets.md AC1–AC5, studio-group2.js
// `catchW`): chat waiting for you, in Catch up's own words, newest first. It
// reads the Home source Close the day reads too (`catchupChat`: Catch up's
// open items, the messages they name, the people and the channels), so it
// keeps working while chat is paused (reading stays on). It replaces CV-22's
// widget, which read the chat store; a saved "chat" tile opens as this one.
//
// A row's one steps are Catch up's: Reply opens the message, Later puts it
// off (Catch up's Later times), Done closes it with Undo. Done and Later take
// the row away at once; the next read settles the list. A click expands the
// tile on that row (HW-3); ⌘-click, or a click in the expanded view, opens the
// message in its conversation (a quiet line opens Catch up).

import { useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { localDayKey } from "@/features/calendar/lens";
import { LaterDialog } from "@/features/chat/catchup/later-dialog";
import { laterHint } from "@/features/chat/catchup/later-times";
import { shapeCatchupWidget } from "@/features/chat/catchup/widget";
import type { ChatChannel, ChatPerson, ChatUnread } from "@/features/chat/model";
import { useToday } from "@/features/tasks/use-today";
import { WorkspaceContext } from "@/features/workspaces/workspace-context";
import { getRuntime } from "@/lib/runtime";
import { formatPastDay, formatTime } from "@/lib/time-format";
import { useTimeRegion } from "@/lib/time-region";
import { undoToast } from "@/lib/undo-toast";
import { useAuth } from "@/providers/auth-provider";

import { useDashboardSource } from "../../context/dashboard-data-context";
import { SourceGate } from "../../kit/source-gate";
import { Tile } from "../../kit/tile";
import { WidgetState } from "../../kit/widget-state";
import type { WidgetComponentProps } from "../../registry/types";
import { openModuleRoute } from "../../widget-nav";
import {
  CATCH_EMPTY,
  CATCH_ERROR,
  CATCH_NAME,
  CATCH_NO_ACCESS,
  type CatchUpActions,
  type CatchUpRow,
  CatchUpView,
  CAUGHT_UP_DRAWING,
} from "./catch-up-parts";

/** The time a row shows: the clock today, else the day ("Yesterday", "Mon"). */
export function catchUpWhen(at: string, now: Date): string {
  return localDayKey(new Date(at)) === localDayKey(now) ? formatTime(at) : formatPastDay(at, now);
}

// ── Rows taken away at once (Done, Later) until a read after the write ───────
//
// Each hidden item keeps when its write landed (Infinity while it's out). It
// shows again only once a read that applied after that time still lists it
// (the server kept it open, or a put-off item came due); a failed or dropped
// read keeps it hidden, so it never flashes back over the old list.

type Hidden = ReadonlyMap<string, number>;
const hidden = new Map<string, Hidden>();
const listeners = new Set<() => void>();
const NONE: Hidden = new Map();

function setHidden(widgetId: string, next: Hidden): void {
  if (next.size === 0) hidden.delete(widgetId);
  else hidden.set(widgetId, next);
  for (const fn of listeners) fn();
}

function stamp(widgetId: string, id: string, at: number): void {
  setHidden(widgetId, new Map([...(hidden.get(widgetId) ?? NONE), [id, at]]));
}

/** Taken away while its write is out. */
const hide = (widgetId: string, id: string) => stamp(widgetId, id, Number.POSITIVE_INFINITY);
/** The write landed: the next read decides. */
const landed = (widgetId: string, id: string) => stamp(widgetId, id, Date.now());

function unhide(widgetId: string, id: string): void {
  const now = new Map(hidden.get(widgetId) ?? NONE);
  now.delete(id);
  setHidden(widgetId, now);
}

/** What stays hidden after a read: listed, and not yet read past its write. */
export function stillHidden(
  mine: Hidden,
  listed: ReadonlySet<string>,
  readAt: number | null,
  failed: boolean,
): Hidden {
  const fresh = readAt !== null && !failed;
  return new Map([...mine].filter(([id, at]) => listed.has(id) && !(fresh && readAt > at)));
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function useHidden(widgetId: string): Hidden {
  return useSyncExternalStore(
    subscribe,
    () => hidden.get(widgetId) ?? NONE,
    () => NONE,
  );
}

// ── Opening ──────────────────────────────────────────────────────────────────

/** The message in its conversation; a line with no message opens Catch up. */
export function openCatchUpRow(row: CatchUpRow): void {
  if (row.quiet || !row.messageId) {
    openModuleRoute("/chat", { view: "catchup" });
    return;
  }
  openModuleRoute("/chat", { c: row.channelId, m: row.messageId });
}

function failed(error: { code: string | null; message: string }, fallback: string): void {
  toast(error.code === null ? "Offline" : error.message || fallback);
}

/** Catch up's rows for a tile (or its box), its source and its one steps. */
export function useCatchUp(widgetId: string) {
  const source = useDashboardSource("catchupChat");
  const workspace = useContext(WorkspaceContext);
  const access = workspace?.modulePermissions.chat !== "none";
  const anwOn = workspace?.anwEnabled ?? false;
  const { userId } = useAuth();
  const region = useTimeRegion();
  const gone = useHidden(widgetId);
  // "Yesterday" turns over at midnight.
  const today = useToday();
  const [later, setLater] = useState<CatchUpRow | null>(null);

  const data = source.data;
  const view = useMemo(() => {
    const byId = <T,>(list: readonly T[] | undefined, key: (t: T) => string) =>
      Object.fromEntries((list ?? []).map((t) => [key(t), t]));
    return userId
      ? shapeCatchupWidget({
          items: data.items,
          messages: data.messages,
          channels: byId<ChatChannel>(data.channels, (c) => c.id),
          unread: byId<ChatUnread>(data.unread, (u) => u.channelId),
          people: byId<ChatPerson>(data.people, (p) => p.userId),
          selfId: userId,
          anwOn,
        })
      : { rows: [], count: 0 };
  }, [data, userId, anwOn]);

  const shown = useMemo(() => {
    const now = new Date();
    const rows: CatchUpRow[] = view.rows
      .filter((r) => !gone.has(r.id))
      .map((r) => ({ ...r, when: catchUpWhen(r.at, now) }));
    return { rows, count: rows.filter((r) => !r.quiet).length };
    // `today` turns the times over at midnight.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, gone, today]);

  // After each read: what the server no longer lists is forgotten; what it
  // still lists after the write comes back (its chain moved on, or it's due).
  const listed = data.items;
  const readAt = source.updatedAt ?? null;
  const readFailed = source.error;
  useEffect(() => {
    const mine = hidden.get(widgetId);
    if (!mine) return;
    const kept = stillHidden(mine, new Set(listed.map((i) => i.id)), readAt, readFailed);
    if (kept.size !== mine.size) setHidden(widgetId, kept);
  }, [listed, readAt, readFailed, widgetId]);

  const reload = source.reload;
  const actions = useMemo<CatchUpActions>(() => {
    const settle = (id: string) => {
      landed(widgetId, id);
      void reload();
    };
    return {
      reply: (row) => openCatchUpRow(row),
      later: (row) => setLater(row),
      done: (row) => {
        const rt = getRuntime()?.chat;
        if (!rt) return;
        hide(widgetId, row.id);
        void rt.catchupDone([{ id: row.id, seenMessageId: row.messageId }]).then((res) => {
          if (res.error) {
            unhide(widgetId, row.id);
            failed(res.error, "Couldn't clear it.");
            return;
          }
          settle(row.id);
          undoToast("Done", {
            onUndo: () => {
              void rt.catchupReopen([row.id]).then((r) => {
                if (r.error) failed(r.error, "Couldn't bring it back.");
                // Open again: shown at once if it's still hidden, else on the read.
                unhide(widgetId, row.id);
                void reload();
              });
            },
          });
        });
      },
    };
  }, [widgetId, reload]);

  /** Later's pick: by item, as Catch up does (a chain's newest reply may be gone). */
  const putOff = (row: CatchUpRow, at: string) => {
    setLater(null);
    const rt = getRuntime()?.chat;
    if (!rt) return;
    hide(widgetId, row.id);
    void rt.remind({ itemIds: [row.id], at }).then((res) => {
      if (res.error) {
        unhide(widgetId, row.id);
        failed(res.error, "Couldn't put it off.");
        return;
      }
      landed(widgetId, row.id);
      void source.reload();
      toast(`Back ${laterHint(new Date(at), new Date(), region.timeZone, region.hour12)}`);
    });
  };

  const laterDialog = (
    <LaterDialog
      open={later !== null}
      title="Later"
      description="When should it come back to Catch up?"
      onPick={(at) => later && putOff(later, at)}
      onClose={() => setLater(null)}
    />
  );

  return { ...shown, source, access, actions, laterDialog };
}

export function CatchUpWidget({ widget }: WidgetComponentProps) {
  const { rows, count, source, access, actions, laterDialog } = useCatchUp(widget.id);
  if (!access) {
    return (
      <Tile name={CATCH_NAME}>
        <WidgetState kind="noAccess" title={CATCH_NO_ACCESS} />
      </Tile>
    );
  }
  return (
    <>
      <SourceGate
        tile={{ name: CATCH_NAME }}
        source={source}
        isEmpty={rows.length === 0}
        empty={{ title: CATCH_EMPTY, illustration: CAUGHT_UP_DRAWING }}
        errorTitle={CATCH_ERROR}
      >
        {(stale) => (
          <CatchUpView
            rows={rows}
            count={count}
            stale={stale}
            actions={actions}
            onOpen={openCatchUpRow}
          />
        )}
      </SourceGate>
      {laterDialog}
    </>
  );
}
