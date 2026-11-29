// The agents line's state (specs/mail-v4.md §13, MV4-11): what the engine applied since
// you last looked, read again whenever the conversations or drafts change (the queue
// drains on sync). Review shows what it opened with and marks it seen, so the line goes
// until the next applied request; Undo all undoes every one and says so in one toast.
// Idle while v4 is off, outside the Inbox, or with an engine that has no agents' queue.

import { type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { MailAgentAction, MailAgentFeed, MailEngine } from "@/lib/runtime.types.mail-engine";

import { KEYED_TOAST } from "../ui/mail-toast";
import { type V4AgentReviewRow, V4AgentsLine, V4AgentsReview } from "./agents-line";
import {
  agentActionLabel,
  agentLineText,
  agentNames,
  agentSinceMs,
  agentWhen,
  undoAllText,
} from "./agents-model";

type Review = { who: string; since: string; rows: V4AgentReviewRow[] };

/** The applied requests since you last looked, kept fresh; null without the queue. */
function useAgentFeed(engine: MailEngine | null): [MailAgentFeed | null, () => void] {
  const [feed, setFeed] = useState<MailAgentFeed | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    const read = engine?.agentActions;
    if (!engine || !read) return;
    let live = true;
    const load = () =>
      void read.call(engine).then(
        (f) => {
          if (live) setFeed(f);
        },
        () => {},
      );
    load();
    const off = engine.subscribe((e) => {
      if (e.kind === "threads_changed" || e.kind === "draft_changed") load();
    });
    return () => {
      live = false;
      off();
    };
  }, [engine, nonce]);
  return [engine?.agentActions ? feed : null, () => setNonce((n) => n + 1)];
}

export function useV4Agents(a: {
  enabled: boolean;
  engine: MailEngine | null;
  nowMs: number;
  /** The Inbox's own list is on show (not a place, a search or an opened group). */
  inbox: boolean;
}): { line: ReactNode; sheet: ReactNode } {
  const engine = a.enabled ? a.engine : null;
  const [feed, reload] = useAgentFeed(engine);
  const [review, setReview] = useState<Review | null>(null);
  const actions = feed?.actions ?? [];
  const seenAtMs = feed?.seenAtMs ?? null;
  const text = agentLineText(actions, seenAtMs, a.nowMs);
  const since = actions.length > 0 ? agentWhen(agentSinceMs(actions, seenAtMs), a.nowMs) : "";
  const who = agentNames(actions);

  // Only what you were shown is marked seen: a request applied meanwhile keeps the line.
  const markSeen = async (ids: readonly string[]) => {
    const mark = engine?.markAgentActionsSeen;
    if (engine && mark && ids.length > 0) await mark.call(engine, [...ids]).catch(() => {});
    reload();
  };
  /** The ids undone, or null when the undo failed (nothing changes, so you can retry). */
  const undo = async (ids: string[]): Promise<string[] | null> => {
    const run = engine?.undoAgentActions;
    if (!engine || !run) return null;
    const res = await run.call(engine, ids).catch(() => null);
    if (!res) toast.error("Couldn't undo. Try again in a moment.");
    return res ? res.undone : null;
  };
  const settle = (ids: readonly string[], undone: readonly string[]) =>
    setReview((r) =>
      r
        ? {
            ...r,
            rows: r.rows.map((row) =>
              ids.includes(row.action.id) && row.state === null
                ? { ...row, state: undone.includes(row.action.id) ? "undone" : "kept" }
                : row,
            ),
          }
        : r,
    );

  // One Undo all at a time: a second click while it runs does nothing (one toast).
  const busy = useRef(false);
  const undoAll = async (
    list: readonly MailAgentAction[],
    shown: readonly string[],
    words: { who: string; since: string },
  ) => {
    if (list.length === 0 || busy.current) return;
    busy.current = true;
    const ids = list.map((x) => x.id);
    const undone = await undo(ids);
    busy.current = false;
    if (!undone) return;
    settle(ids, undone);
    // Counted as the line counts: things, with drafts beside them.
    const things = (xs: readonly MailAgentAction[]) =>
      xs.filter((x) => x.kind !== "draft").length || xs.length;
    const done = list.filter((x) => undone.includes(x.id));
    toast(undoAllText(things(done), things(list), words.who, words.since), {
      className: KEYED_TOAST,
    });
    await markSeen(shown);
  };

  const openReview = () => {
    setReview({
      who,
      since,
      rows: actions.map((action) => ({
        action,
        label: agentActionLabel(action, a.nowMs),
        meta: `${action.agent} at ${agentWhen(action.askedAtMs, a.nowMs)}`,
        state: null,
      })),
    });
    void markSeen(actions.map((x) => x.id));
  };

  const line =
    a.inbox && text && engine?.undoAgentActions ? (
      <V4AgentsLine
        key="agents"
        text={text}
        onReview={openReview}
        onUndoAll={() =>
          void undoAll(
            actions,
            actions.map((x) => x.id),
            { who, since },
          )
        }
      />
    ) : null;
  const sheet = review ? (
    <V4AgentsReview
      title={`What ${review.who} did since ${review.since}`}
      rows={review.rows}
      onUndo={(id) =>
        void undo([id]).then((undone) => {
          if (undone) settle([id], undone);
        })
      }
      onUndoAll={() =>
        void undoAll(
          review.rows.filter((r) => r.state === null).map((r) => r.action),
          review.rows.map((r) => r.action.id),
          review,
        )
      }
      onClose={() => setReview(null)}
    />
  ) : null;
  return { line, sheet };
}
