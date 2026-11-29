// The agents line's state (specs/mail-v4.md §13, MV4-11): what the engine applied since
// you last looked, read again whenever the conversations or drafts change (the queue
// drains on sync). Review shows what it opened with and marks it seen, so the line goes
// until the next applied request; Undo all undoes every one and says so in one toast.
// Idle while v4 is off, outside the Inbox, or with an engine that has no agents' queue.

import { type ReactNode, useEffect, useState } from "react";
import { toast } from "sonner";

import type { MailAgentFeed, MailEngine } from "@/lib/runtime.types.mail-engine";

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

  const markSeen = async () => {
    const mark = engine?.markAgentActionsSeen;
    if (engine && mark) await mark.call(engine).catch(() => {});
    reload();
  };
  const undo = async (ids: string[]): Promise<string[]> => {
    const run = engine?.undoAgentActions;
    if (!engine || !run) return [];
    const res = await run.call(engine, ids).catch(() => null);
    if (!res) {
      toast.error("Couldn't undo. Try again in a moment.");
      return [];
    }
    return res.undone;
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

  const undoAll = async (ids: string[], words: { who: string; since: string }) => {
    if (ids.length === 0) return;
    const undone = await undo(ids);
    settle(ids, undone);
    toast(undoAllText(undone.length, ids.length, words.who, words.since), {
      className: KEYED_TOAST,
    });
    await markSeen();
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
    void markSeen();
  };

  const line =
    a.inbox && text && engine?.undoAgentActions ? (
      <V4AgentsLine
        key="agents"
        text={text}
        onReview={openReview}
        onUndoAll={() =>
          void undoAll(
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
      onUndo={(id) => void undo([id]).then((undone) => settle([id], undone))}
      onUndoAll={() =>
        void undoAll(
          review.rows.filter((r) => r.state === null).map((r) => r.action.id),
          review,
        )
      }
      onClose={() => setReview(null)}
    />
  ) : null;
  return { line, sheet };
}
