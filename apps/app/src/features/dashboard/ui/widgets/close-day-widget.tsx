// HW-16 — W53 Close the day (specs/home-widgets.md, studio-group1.js `closeW`):
// what's still open across modules at the end of the day, each with its one
// step. It reads only what Home already reads: your tasks (the shared store),
// the mail you asked to be reminded about (the desktop engine; none on the
// web, left out quietly), Catch up's open items (`catchupChat`) and today's
// meetings with which of them have a note (`calendar`, `meetingNotes`).
//
// Tomorrow moves a task's scheduled time (its work session with it) to the
// same time tomorrow; Reply opens the thread or the message; Add notes makes
// a note linked to the meeting and opens it. The button rolls every task
// still open to tomorrow and closes the day (H66 a); closed, the tile says
// when and nothing else, until the next morning. Every write has its Undo.

import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { shapeDayLine } from "@/features/calendar/today";
import { newLinkedNoteLinkArgs } from "@/features/notes/linked-notes";
import type { Task } from "@/features/tasks/model";
import { patchOf } from "@/features/tasks/write-plan";
import { WorkspaceContext } from "@/features/workspaces/workspace-context";
import { getRuntime } from "@/lib/runtime";
import { findWorkspaceStore } from "@/lib/sync/store";
import { formatTime } from "@/lib/time-format";
import { useAuth } from "@/providers/auth-provider";

import {
  closeDayConfig,
  type CloseDayItem,
  closeDayItems,
  closedToday,
  closePatch,
  REOPEN_PATCH,
  tomorrowAt,
} from "../../close-day";
import {
  requestDashboardDataRefresh,
  useDashboardSource,
} from "../../context/dashboard-data-context";
import { SourceGate, type SourceSignals } from "../../kit/source-gate";
import type { WidgetComponentProps } from "../../registry/types";
import { openEntity, openModuleRoute } from "../../widget-nav";
import {
  CLOSE_DAY_CLEAR,
  CLOSE_DAY_ERROR,
  CLOSE_DAY_NAME,
  type CloseDayActions,
  CloseDayView,
} from "./close-day-parts";

/** Meetings end and the day turns: look again once a minute. */
const TICK_MS = 60_000;

function useNowMs(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** Add notes writes Notes: editors and admins (owners are admins). */
export function writesNotes(level: string | undefined): boolean {
  return level === "edit" || level === "admin";
}

const tasksWord = (n: number) => (n === 1 ? "1 task" : `${n} tasks`);

/**
 * The tile's state from its reads. The tasks lead: they load first, and a
 * first failure of theirs is the error state with Retry (AC13), a later one
 * "Updated" at their last good read. Mail, chat and the meetings' notes only
 * hold the tile while they have no answer at all, so "Nothing left open"
 * never shows before they've spoken; a failed one leaves its rows out.
 */
export function closeDaySignals(
  tasks: SourceSignals,
  others: readonly SourceSignals[],
): SourceSignals {
  // A read on its way that has never answered (a gated-off one isn't loading).
  const waiting = others.some((s) => s.loading && (s.updatedAt ?? null) === null);
  return {
    loading: tasks.loading || waiting,
    error: tasks.error,
    updatedAt: waiting ? null : (tasks.updatedAt ?? null),
  };
}

export function useCloseDay(
  config: Record<string, unknown>,
  canWrite: boolean,
  updateConfig: (patch: Record<string, unknown>) => void,
) {
  const tasks = useDashboardSource("tasks");
  const calendar = useDashboardSource("calendar");
  const shared = useDashboardSource("calendarShared");
  const mail = useDashboardSource("waitingMail");
  const chat = useDashboardSource("catchupChat");
  const notes = useDashboardSource("meetingNotes");
  const workspaceId = useDashboardSource("workspaceId");
  const workspace = useContext(WorkspaceContext);
  const anwOn = workspace?.anwEnabled ?? false;
  const canAddNotes = writesNotes(workspace?.modulePermissions.notes);
  const { userId } = useAuth();
  const nowMs = useNowMs();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const buckets = tasks.data.buckets;
  const projectNames = useMemo(() => new Map(buckets.map((b) => [b.id, b.name])), [buckets]);
  const dayKey = new Date(nowMs).toDateString();
  // Today's meetings (your own day, as Today draws it); shaped again when the day turns.
  const day = useMemo(
    () =>
      shapeDayLine({
        tasks: [],
        events: calendar.data.events,
        accounts: calendar.data.accounts,
        self: userId,
        shared: shared.data,
        now: new Date(),
      }).items,
    // `dayKey` turns the shape over at midnight.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [calendar.data.events, calendar.data.accounts, userId, shared.data, dayKey],
  );
  // On the web there's no mail engine: mail is left out, quietly.
  const desktop = Boolean(getRuntime()?.email.engine);
  const items = useMemo(
    () =>
      closeDayItems({
        me: userId,
        tasks: tasks.data.tasks,
        projectNames,
        mail: desktop ? mail.data.rows : null,
        chat: chat.data,
        anwOn,
        day,
        meetingNotes: notes.data,
        nowMs,
      }),
    [
      userId,
      tasks.data.tasks,
      projectNames,
      desktop,
      mail.data.rows,
      chat.data,
      anwOn,
      day,
      notes.data,
      nowMs,
    ],
  );
  const closedAtMs = closedToday(closeDayConfig(config), nowMs);
  const closedAt = closedAtMs === null ? null : formatTime(closedAtMs);

  // The latest values for the actions, which outlive a render (a toast's Undo).
  const latest = useRef({ items, updateConfig, canWrite });
  useEffect(() => {
    latest.current = { items, updateConfig, canWrite };
  });

  const actions = useMemo<CloseDayActions>(() => {
    const store = () => {
      const runtime = getRuntime();
      if (!runtime || !workspaceId) return null;
      const found = findWorkspaceStore(runtime, workspaceId);
      return found ? { runtime, store: found, workspaceId } : null;
    };

    /** Move tasks to these times; resolves to how many moved, and the ones that didn't. */
    const reschedule = async (moves: readonly { id: string; to: string }[]) => {
      const found = store();
      if (!found) throw new Error("No store");
      const { runtime, store: s, workspaceId: ws } = found;
      const write = s.begin(moves.map((m) => patchOf(m.id, { scheduledAt: m.to })));
      const results = await Promise.allSettled(
        moves.map((m) =>
          runtime.tasks.opReschedule({ workspaceId: ws, taskId: m.id, scheduledAt: m.to }),
        ),
      );
      const saved: Task[] = [];
      for (const r of results) if (r.status === "fulfilled") saved.push(r.value);
      // The server's rows become the copy; a refused one goes back to what it was.
      if (saved.length > 0) write.settle({ tasks: saved });
      else write.fail();
      const failed = moves.filter((_, i) => results[i]?.status === "rejected").map((m) => m.id);
      return { moved: saved.length, failed };
    };

    const run = (work: () => Promise<void>) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      void work().finally(() => {
        busyRef.current = false;
        setBusy(false);
      });
    };

    /** Put tasks back where they were; rejects if any stayed (the Undo says so). */
    const moveBack = async (moves: readonly { id: string; to: string }[]) => {
      const { failed } = await reschedule(moves);
      requestDashboardDataRefresh();
      if (failed.length > 0) throw new Error("Refused");
    };

    const reopen = () => {
      latest.current.updateConfig({ ...REOPEN_PATCH });
    };

    /** Close the day now, with an Undo that opens it again. */
    const closeNow = (said: string, undoMoves?: () => Promise<void>) => {
      latest.current.updateConfig(closePatch(Date.now()));
      toast(said, {
        action: {
          label: "Undo",
          onClick: () => {
            reopen();
            if (undoMoves) {
              undoMoves().catch(() => toast.error("Couldn't move those back."));
            }
          },
        },
      });
    };

    const tomorrow = (item: CloseDayItem) => {
      const from = item.scheduledAt;
      if (!from || !latest.current.canWrite) return;
      run(async () => {
        try {
          const { moved } = await reschedule([{ id: item.id, to: tomorrowAt(from, Date.now()) }]);
          if (moved === 0) throw new Error("Refused");
        } catch {
          toast.error("Couldn't move that to tomorrow.");
          return;
        }
        requestDashboardDataRefresh();
        toast("Moved to tomorrow", {
          action: {
            label: "Undo",
            onClick: () => {
              moveBack([{ id: item.id, to: from }]).catch(() =>
                toast.error("Couldn't move that back."),
              );
            },
          },
        });
      });
    };

    const addNotes = (item: CloseDayItem) => {
      const runtime = getRuntime();
      if (!runtime || !workspaceId) return;
      run(async () => {
        try {
          const note = await runtime.notesV2.create({ workspaceId, title: item.title });
          await runtime.spine.createLink({
            workspaceId,
            ...newLinkedNoteLinkArgs({ type: "event", id: item.id }, note),
            sourceLabel: item.title,
          });
          requestDashboardDataRefresh();
          openEntity("note", note.id);
        } catch {
          toast.error("Couldn't add notes to that meeting.");
        }
      });
    };

    const open = (item: CloseDayItem) => {
      if (item.kind === "task") openEntity("task", item.id);
      else if (item.kind === "meeting") openEntity("event", item.id);
      else if (item.kind === "mail") openModuleRoute("/email", { thread: item.id });
      else if (item.chat) {
        const { channelId, messageId } = item.chat;
        openModuleRoute("/chat", messageId ? { c: channelId, m: messageId } : { c: channelId });
      }
    };

    return {
      step: (item) => {
        if (item.kind === "task") tomorrow(item);
        else if (item.kind === "meeting") addNotes(item);
        else open(item);
      },
      open,
      roll: () => {
        const { items: now, canWrite: writes } = latest.current;
        const moves = writes
          ? now
              .filter((i) => i.kind === "task" && i.scheduledAt)
              .map((i) => ({ id: i.id, from: i.scheduledAt as string }))
          : [];
        if (moves.length === 0) {
          closeNow("Day closed");
          return;
        }
        run(async () => {
          const at = Date.now();
          let result: { moved: number; failed: string[] };
          try {
            result = await reschedule(moves.map((m) => ({ id: m.id, to: tomorrowAt(m.from, at) })));
          } catch {
            toast.error("Couldn't move your tasks to tomorrow.");
            return;
          }
          requestDashboardDataRefresh();
          const back = () =>
            moveBack(
              moves
                .filter((m) => !result.failed.includes(m.id))
                .map((m) => ({ id: m.id, to: m.from })),
            );
          if (result.failed.length > 0) {
            // Some stayed: the day isn't closed over them.
            toast.error(`Couldn't move ${tasksWord(result.failed.length)} to tomorrow.`, {
              action:
                result.moved > 0
                  ? {
                      label: "Undo",
                      onClick: () => {
                        back().catch(() => toast.error("Couldn't move those back."));
                      },
                    }
                  : undefined,
            });
            return;
          }
          closeNow(`Moved ${tasksWord(result.moved)} to tomorrow`, back);
        });
      },
      close: () => closeNow("Day closed"),
    };
  }, [workspaceId]);

  const source = useMemo(
    () => ({
      ...closeDaySignals(tasks, [chat, notes]),
      reload: async () => {
        await Promise.all([
          tasks.reload(),
          calendar.reload(),
          mail.reload(),
          chat.reload(),
          notes.reload(),
        ]);
      },
    }),
    [tasks, calendar, mail, chat, notes],
  );
  return { items, actions, source, closedAt, canAddNotes, busy };
}

export function CloseDayWidget({ widget, canWrite, updateConfig }: WidgetComponentProps) {
  const { items, actions, source, closedAt, canAddNotes, busy } = useCloseDay(
    widget.config,
    canWrite,
    updateConfig,
  );
  return (
    <SourceGate
      tile={{ name: CLOSE_DAY_NAME }}
      source={source}
      isEmpty={false}
      empty={{ title: CLOSE_DAY_CLEAR }}
      errorTitle={CLOSE_DAY_ERROR}
    >
      {(stale) => (
        <CloseDayView
          items={items}
          actions={actions}
          closedAt={closedAt}
          canWrite={canWrite}
          canAddNotes={canAddNotes}
          busy={busy}
          stale={stale}
        />
      )}
    </SourceGate>
  );
}
