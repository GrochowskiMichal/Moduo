// The row flags the mail engine can't give (a task and its due day, an assignee,
// an agent's draft, a new reply, an invite's time, a grouped sender's summary),
// by thread id. On the real backend the email's task and its assignee come from the
// spine's links and Tasks (`row-links.ts`); the rest will come from Calendar and the
// agents' queue. In the lab the `v4` fixture world stands in (`testing/v4-fixture.ts`,
// loaded on demand so the fixture stays out of the main bundle).

import { useContext, useEffect, useMemo, useState } from "react";

import { useAuth } from "@/providers/auth-provider";

import { WorkspaceContext } from "../../workspaces/workspace-context";
import { mailEngineMode, mailFixtureScenario } from "../engine/behavior";
import { useAssignedMarks } from "./assigned-marks";
import type { MailRowExtras } from "./list-model";
import { useLinkedRowExtras } from "./row-links";

const NONE: Readonly<Record<string, MailRowExtras>> = {};

/** Loads the v4 fixture's extras, mapped to what a row shows. */
async function fixtureExtras(nowMs: number): Promise<Record<string, MailRowExtras>> {
  const { v4Extras, V4_PEOPLE } = await import("../testing/v4-fixture");
  const out: Record<string, MailRowExtras> = {};
  for (const [id, x] of Object.entries(v4Extras(nowMs))) {
    const assignee = x.assignedTo ? V4_PEOPLE[x.assignedTo].name.split(" ")[0] : undefined;
    const entries: [keyof MailRowExtras, unknown][] = [
      ["task", x.task?.status === "todo" ? { due: x.task.due } : undefined],
      ["newReply", x.newReply || undefined],
      ["assignedTo", assignee],
      ["agentDraft", x.agentDraft || undefined],
      ["attachment", x.attachment],
      ["inviteAtMs", x.invite?.startMs],
      ["groupSummary", x.groupSummary],
    ];
    out[id] = Object.fromEntries(entries.filter(([, v]) => v !== undefined)) as MailRowExtras;
  }
  return out;
}

/** The rows you assigned this session say so (MV4-10): "Assigned to Tomasz". */
export function withAssigned(
  extras: Readonly<Record<string, MailRowExtras>>,
  marks: Readonly<Record<string, string>>,
): Readonly<Record<string, MailRowExtras>> {
  const ids = Object.keys(marks);
  if (ids.length === 0) return extras;
  const out = { ...extras };
  for (const id of ids) out[id] = { ...out[id], assignedTo: marks[id] };
  return out;
}

/** The link flags under the fixture's or this session's: an email's own task and
 *  assignee from the spine and Tasks fill in what the others don't say. */
export function withLinked(
  extras: Readonly<Record<string, MailRowExtras>>,
  linked: Readonly<Record<string, MailRowExtras>>,
): Readonly<Record<string, MailRowExtras>> {
  const ids = Object.keys(linked);
  if (ids.length === 0) return extras;
  const out = { ...extras };
  for (const id of ids) out[id] = { ...linked[id], ...out[id] };
  return out;
}

/** The extras for the rows on screen, by thread id: the v4 fixture's in the lab; else
 *  each email's open task (its due day) and a teammate's name from the spine's links and
 *  Tasks, and the rows you assigned this session. */
export function useRowExtras(
  nowMs: number,
  enabled = true,
): Readonly<Record<string, MailRowExtras>> {
  const [extras, setExtras] = useState(NONE);
  // One read per local day: the extras' dates are written on the clock's day.
  const day = new Date(nowMs).toDateString();
  useEffect(() => {
    if (!enabled || mailEngineMode() !== "fixture" || !mailFixtureScenario().includes("v4")) return;
    let live = true;
    void fixtureExtras(new Date(day).getTime() + 12 * 3_600_000).then(
      (x) => {
        if (live) setExtras(x);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [day, enabled]);
  const workspaceId = useContext(WorkspaceContext)?.selectedWorkspaceId ?? null;
  const marks = useAssignedMarks(useAuth().userId, workspaceId);
  const linked = useLinkedRowExtras(enabled, workspaceId);
  return useMemo(() => withAssigned(withLinked(extras, linked), marks), [extras, linked, marks]);
}

/** People's companies (Contacts' stand-in in the v4 fixture), by lower-case address. */
export function useCompanies(enabled: boolean): (email: string) => string | undefined {
  const [map, setMap] = useState<ReadonlyMap<string, string>>(() => new Map());
  useEffect(() => {
    if (!enabled || mailEngineMode() !== "fixture" || !mailFixtureScenario().includes("v4")) return;
    let live = true;
    void import("../testing/v4-fixture").then(
      ({ V4_PEOPLE }) => {
        const out = new Map<string, string>();
        for (const p of Object.values(V4_PEOPLE) as { email: string; company?: string }[])
          if (p.company) out.set(p.email.toLowerCase(), p.company);
        if (live) setMap(out);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [enabled]);
  return (email) => map.get(email.toLowerCase());
}
