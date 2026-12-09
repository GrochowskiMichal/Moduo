// Details' History (specs/mail-v4.md §8, §13, 2a:agents-history): what agents did to
// the open conversation ("Claude linked it to Fjordline, Spring", "Claude pinned it"),
// oldest first, then when you last opened it on this computer ("You opened it").
// Read from the engine's agents' queue; without it (or with nothing an agent did) the
// panel shows no History.

import { useEffect, useState } from "react";

import type { MailAgentAction, MailEngine } from "@/lib/runtime.types.mail-engine";

import { agentHistoryLabel, agentWhen } from "./agents-model";
import type { V4PanelFacts } from "./panel-model";
import { readRecentlySeen } from "./recently-seen";

type History = V4PanelFacts["history"];

/** The History lines: the agents' actions, then when you last opened it. */
export function agentHistory(
  actions: readonly MailAgentAction[],
  openedAtMs: number | null,
  nowMs: number,
): History {
  if (actions.length === 0) return [];
  const out: History = actions.map((x) => ({
    label: agentHistoryLabel(x, nowMs),
    when: agentWhen(x.askedAtMs, nowMs),
    agent: true,
  }));
  if (openedAtMs !== null && openedAtMs > 0)
    out.push({ label: "You opened it", when: agentWhen(openedAtMs, nowMs), agent: false });
  return out;
}

/** The open conversation's History, or null while it reads (or without the queue). */
export function useAgentHistory(
  engine: MailEngine | null,
  threadId: string | null,
  version: number,
  userId: string | null,
  nowMs: number,
): History | null {
  const [state, setState] = useState<{ id: string; actions: MailAgentAction[] } | null>(null);
  useEffect(() => {
    const read = engine?.agentActions;
    if (!engine || !read || !threadId) return;
    let live = true;
    void read.call(engine, { threadId }).then(
      (f) => {
        if (live) setState({ id: threadId, actions: f.actions });
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [engine, threadId, version]);
  if (!state || state.id !== threadId) return null;
  const opened = readRecentlySeen(userId).find((e) => e.id === threadId)?.at ?? null;
  return agentHistory(state.actions, opened, nowMs);
}
