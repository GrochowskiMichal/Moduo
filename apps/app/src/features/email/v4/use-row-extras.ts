// The row flags the mail engine can't give (a task and its due day, an assignee,
// an agent's draft, a new reply, an invite's time, a grouped sender's summary),
// by thread id. Tasks, Calendar and the agents' queue will feed them; until then
// the `v4` fixture world stands in (`testing/v4-fixture.ts`, loaded on demand so
// the fixture stays out of the main bundle). Anywhere else the rows show the
// engine's own facts only.

import { useEffect, useState } from "react";

import { mailEngineMode, mailFixtureScenario } from "../engine/behavior";
import type { MailRowExtras } from "./list-model";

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

/** The extras for the rows on screen, by thread id (empty outside the v4 fixture). */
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
  return extras;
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
