/**
 * The person's pending proposed new and moved events (ANW-10, AC15), for the
 * calendar's dashed blocks. Re-reads whenever `watch` says a proposal moved
 * (the chat feed), so a decided one leaves the grid. Empty while ANW is off,
 * while the first read is out and when a read fails (the message is still in
 * the D.I. channel); a later failed read keeps the last answer.
 */

import { useEffect, useState } from "react";

import type { AnwRuntime, CalendarProposal } from "../../../lib/runtime.types.anw";
import { useAnw } from "../../anw/use-anw";
import type { ProposalWatch } from "../../anw/use-proposal-watch";

type Reader = { anw?: Pick<AnwRuntime, "calendarProposals"> } | null;

const NONE: CalendarProposal[] = [];

export function useCalendarProposals(
  runtime: Reader,
  workspaceId: string | null,
  watch: ProposalWatch | undefined,
): CalendarProposal[] {
  const { enabled } = useAnw();
  const anw = runtime?.anw;
  // Tagged with the workspace it was read for, so another one's never shows.
  const [read, setRead] = useState<{ workspaceId: string; list: CalendarProposal[] } | null>(null);

  useEffect(() => {
    if (!enabled || !anw?.calendarProposals || !workspaceId) return;
    let active = true;
    let seq = 0;
    const load = async () => {
      const mine = ++seq;
      try {
        const list = await anw.calendarProposals(workspaceId);
        if (active && mine === seq) setRead({ workspaceId, list });
      } catch {
        // Keep the last answer; the message is still in the D.I. channel.
      }
    };
    void load();
    const stop = watch?.(() => void load());
    return () => {
      active = false;
      stop?.();
    };
  }, [enabled, anw, workspaceId, watch]);

  if (!enabled || !workspaceId || read?.workspaceId !== workspaceId) return NONE;
  return read.list;
}
