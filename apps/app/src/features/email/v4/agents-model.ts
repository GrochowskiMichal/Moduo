// The agents' words in Mail v4 (specs/mail-v4.md §13, 60 a, AC61): the line atop the
// inbox ("Claude did 12 things since 9:00: 7 Done, 3 snoozed, 2 linked, 1 draft"),
// each action as Review lists it, Details' History ("Claude pinned it") and Undo all's
// one toast. The agent's name is plain text; no colour or badge marks it.
//
// Counting (a proposed call): "things" are the changes to conversations (Done, snoozed,
// linked, pinned, labelled); a draft is named beside them, as round 2a drew it ("… 2
// linked · 1 draft"), so the drawn sentence reads true.

import type { MailAccount, MailAgentAction } from "@/lib/runtime.types.mail-engine";

import { clockOf, dayLabel } from "./panel-model";

const DAY_MS = 86_400_000;

const midnight = (ms: number) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/** "9:00" today, "yesterday 18:20", "Mon 18:20" this week, else "24 Nov 18:20". */
export function agentWhen(ms: number, nowMs: number): string {
  const days = Math.round((midnight(nowMs) - midnight(ms)) / DAY_MS);
  if (days === 0) return clockOf(ms);
  if (days === 1) return `yesterday ${clockOf(ms)}`;
  return `${dayLabel(ms, nowMs)} ${clockOf(ms)}`;
}

/** "Claude", "Claude and Codex", "3 agents". */
export function agentNames(actions: readonly MailAgentAction[]): string {
  const names = [...new Set(actions.map((a) => a.agent.trim() || "An agent"))];
  if (names.length <= 2) return names.join(" and ");
  return `${names.length} agents`;
}

const PARTS: [MailAgentAction["kind"], (n: number) => string][] = [
  ["done", (n) => `${n} Done`],
  ["snooze", (n) => `${n} snoozed`],
  ["link", (n) => `${n} linked`],
  ["pin", (n) => `${n} pinned`],
  ["label", (n) => `${n} labelled`],
];

/** Where the line starts counting: when you last looked, else the first request. */
export function agentSinceMs(actions: readonly MailAgentAction[], seenAtMs: number | null): number {
  if (seenAtMs !== null) return seenAtMs;
  return Math.min(...actions.map((a) => a.askedAtMs));
}

/** The line atop the inbox; null when nothing applied since you last looked. */
export function agentLineText(
  actions: readonly MailAgentAction[],
  seenAtMs: number | null,
  nowMs: number,
): string | null {
  if (actions.length === 0) return null;
  const who = agentNames(actions);
  const since = agentWhen(agentSinceMs(actions, seenAtMs), nowMs);
  const count = (k: MailAgentAction["kind"]) => actions.filter((a) => a.kind === k).length;
  const drafts = count("draft");
  const draftWord = `${drafts} draft${drafts === 1 ? "" : "s"}`;
  const things = actions.length - drafts;
  if (things === 0) return `${who} wrote ${draftWord} since ${since}`;
  const parts = PARTS.filter(([k]) => count(k) > 0).map(([k, say]) => say(count(k)));
  if (drafts > 0) parts.push(draftWord);
  return `${who} did ${things} thing${things === 1 ? "" : "s"} since ${since}: ${parts.join(", ")}`;
}

/** What Review names an action ("Snoozed to Mon 9:00", "Linked to Fjordline, Spring"). */
export function agentActionLabel(a: MailAgentAction, nowMs: number): string {
  switch (a.kind) {
    case "done":
      return "Done";
    case "snooze":
      return a.untilMs ? `Snoozed to ${agentWhen(a.untilMs, nowMs)}` : "Snoozed";
    case "pin":
      return "Pinned";
    case "label":
      return a.target ? `Labelled ${a.target}` : "Labelled";
    case "link":
      return a.target ? `Linked to ${a.target}` : "Linked";
    case "draft":
      return "Drafted a reply";
  }
}

/** Details' History line: "Claude pinned it", "Claude linked it to Fjordline, Spring". */
export function agentHistoryLabel(a: MailAgentAction, nowMs: number): string {
  const who = a.agent.trim() || "An agent";
  switch (a.kind) {
    case "done":
      return `${who} marked it Done`;
    case "snooze":
      return a.untilMs
        ? `${who} snoozed it to ${agentWhen(a.untilMs, nowMs)}`
        : `${who} snoozed it`;
    case "pin":
      return `${who} pinned it`;
    case "label":
      return a.target ? `${who} labelled it ${a.target}` : `${who} labelled it`;
    case "link":
      return a.target ? `${who} linked it to ${a.target}` : `${who} linked it`;
    case "draft":
      return `${who} wrote a draft reply`;
  }
}

/** Undo all's one toast: what it undid, and that your own moves stay. */
export function undoAllText(undone: number, of: number, who: string, since: string): string {
  if (undone === of) return `Undid everything ${who} did since ${since}`;
  if (undone === 0) return "Nothing to undo. Your own moves stay.";
  return `Undid ${undone} of ${of}. Your own moves stay.`;
}

/** Undo all's counts, things and drafts apart, as the line counts them. */
export type AgentUndoCount = { things: number; drafts: number };

export function agentUndoCount(actions: readonly MailAgentAction[]): AgentUndoCount {
  const drafts = actions.filter((x) => x.kind === "draft").length;
  return { things: actions.length - drafts, drafts };
}

/**
 * Undo all's toast with things and drafts counted apart: "Undid everything …" only when
 * both all went; "Undid 2 of 3 things and 1 draft." when part of it did.
 */
export function undoAllWords(
  undone: AgentUndoCount,
  of: AgentUndoCount,
  who: string,
  since: string,
): string {
  const all = undone.things + undone.drafts;
  const total = of.things + of.drafts;
  // One kind only: the plain count reads true.
  if (of.drafts === 0 || of.things === 0 || all === 0 || all === total)
    return undoAllText(all, total, who, since);
  const things = `${undone.things} of ${of.things} thing${of.things === 1 ? "" : "s"}`;
  const drafts =
    undone.drafts === of.drafts
      ? `${of.drafts === 1 ? "the" : `all ${of.drafts}`} draft${of.drafts === 1 ? "" : "s"}`
      : `${undone.drafts} of ${of.drafts} draft${of.drafts === 1 ? "" : "s"}`;
  return `Undid ${things} and ${drafts}. Your own moves stay.`;
}

/** "Agents can read email bodies" (per account, off by default): only `true` allows it. */
export function agentsCanReadBodies(account: Pick<MailAccount, "agentsReadBodies">): boolean {
  return account.agentsReadBodies === true;
}
