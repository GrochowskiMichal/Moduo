// MV4-11: the agents' request queue on the fixture engine, the stand-in for Mike's
// (decision 15: a Supabase table written by the MCP tools, drained by the engine on
// sync), in the `v4` world only. Requests apply when Mail opens (a computer that was
// off applies them then); a send is refused and never applied or counted; a request on
// a conversation you moved after it was asked doesn't apply (your move wins), and Undo
// leaves alone what you've moved since. Agents read a body only where the account
// allows it ("Agents can read email bodies", off by default).

import type { MailMailboxRole, MailOpKind } from "@contracts/mail";

import type {
  MailAgentAction,
  MailAgentActionKind,
  MailEngine,
  MailThreadRow,
} from "@/lib/runtime.types.mail-engine";

import type { ThreadState } from "./fake-engine";
import { type FakeAgentRequest, v4AgentLab } from "./v4-agents-world";

export type { FakeAgentRequest } from "./v4-agents-world";

/** Your ops that move a conversation (your move wins over an agent's request). */
const MOVES = new Set<MailOpKind>([
  "done",
  "undone",
  "delete",
  "restore",
  "spam",
  "not_spam",
  "move",
  "snooze",
  "unsnooze",
]);

type Applied = MailAgentAction & {
  seq: number;
  undone: boolean;
  before: { role: MailMailboxRole; row: MailThreadRow };
};

/** The lab's handle on the queue, for tests and lab states. */
export type FakeAgents = {
  /** Puts a request in the queue (as an MCP tool would). */
  queue(req: FakeAgentRequest): void;
  /** Applies the queue (the engine's next sync). */
  drain(): void;
  /** Requests turned down, with why (a send). */
  refused: { id: string; reason: string }[];
  /** Requests that didn't apply: the conversation was gone or you'd moved it since. */
  skipped: string[];
  /** You moved a conversation (another device, or before the queue drained). */
  movedByYou(threadId: string, atMs: number): void;
  setReadBodies(accountId: string, on: boolean): void;
  /** What an agent reads of a conversation: the body only where the account allows. */
  agentRead(threadId: string): { from: string; subject: string; body: string | null } | null;
};

const LAB = new WeakMap<MailEngine, FakeAgents>();

/** The fixture engine's agents' queue, or null outside the v4 world. */
export function fakeAgentsOf(engine: MailEngine): FakeAgents | null {
  return LAB.get(engine) ?? null;
}

const fromOf = (row: MailThreadRow) => row.senders.at(-1)?.name || row.senders.at(-1)?.email || "";

function applyKind(t: ThreadState, r: FakeAgentRequest, threads: Map<string, ThreadState>) {
  const row = t.row;
  if (r.kind === "done") {
    if (t.role === "inbox") t.role = "archive";
    row.setAsideAtMs = null;
    row.doneAtMs = r.askedAtMs;
  } else if (r.kind === "snooze") {
    row.snoozedUntilMs = r.untilMs ?? r.askedAtMs + 86_400_000;
    row.setAsideAtMs = null;
  } else if (r.kind === "pin") row.pinned = true;
  else if (r.kind === "draft") {
    row.agentDraftBy = r.agent;
    const draft = r.draftId ? threads.get(r.draftId) : undefined;
    if (draft) draft.row.agentDraftBy = r.agent;
  }
  // A link or a label lives outside the conversation's place (the spine, its labels).
}

function undoKind(a: Applied, t: ThreadState, threads: Map<string, ThreadState>) {
  if (a.kind === "done") {
    t.role = a.before.role;
    t.row.setAsideAtMs = a.before.row.setAsideAtMs ?? null;
    t.row.doneAtMs = a.before.row.doneAtMs ?? null;
  } else if (a.kind === "snooze") {
    t.row.snoozedUntilMs = a.before.row.snoozedUntilMs;
    t.row.setAsideAtMs = a.before.row.setAsideAtMs ?? null;
  } else if (a.kind === "pin") t.row.pinned = a.before.row.pinned;
  else if (a.kind === "draft") {
    t.row.agentDraftBy = null;
    if (a.draftId) threads.delete(a.draftId);
  }
}

const strip = ({ seq: _s, undone: _u, before: _b, ...a }: Applied): MailAgentAction => a;

export function v4AgentsParts(d: {
  engine: MailEngine;
  threads: Map<string, ThreadState>;
  scenario: ReadonlySet<string>;
  now: () => number;
  touched: (ids: string[]) => void;
}) {
  const { engine, threads, now } = d;
  let seq = 0;
  const applied: Applied[] = [];
  const pending: FakeAgentRequest[] = [];
  // When you moved each conversation: the clock (against a request's ask) and the order
  // (against an applied request, for Undo).
  const moved = new Map<string, { ms: number; seq: number }>();
  const youMoved = (id: string, ms = now()) => void moved.set(id, { ms, seq: ++seq });
  const bodies = new Set<string>();
  const seen = new Set<string>();
  let seenAtMs: number | null = null;

  const apply = (r: FakeAgentRequest & { kind: MailAgentActionKind }, t: ThreadState) => {
    const before = { role: t.role, row: { ...t.row } };
    applyKind(t, r, threads);
    applied.push({
      ...r,
      accountId: t.row.accountId,
      from: fromOf(t.row),
      subject: t.row.subject,
      appliedAtMs: now(),
      seq: ++seq,
      undone: false,
      before,
    });
  };

  const lab: FakeAgents = {
    queue: (req) => void pending.push(req),
    drain() {
      const ids: string[] = [];
      for (const r of pending.splice(0)) {
        const t = threads.get(r.threadId);
        if (r.kind === "send") {
          lab.refused.push({ id: r.id, reason: "Agents can't send email." });
        } else if (!t || (moved.get(r.threadId)?.ms ?? -Infinity) > r.askedAtMs) {
          lab.skipped.push(r.id);
        } else {
          apply({ ...r, kind: r.kind }, t);
          ids.push(r.threadId);
        }
      }
      if (ids.length > 0) d.touched(ids);
    },
    refused: [],
    skipped: [],
    movedByYou: (threadId, atMs) => youMoved(threadId, atMs),
    setReadBodies(accountId, on) {
      if (on) bodies.add(accountId);
      else bodies.delete(accountId);
    },
    agentRead(threadId) {
      const t = threads.get(threadId);
      if (!t) return null;
      const newest = t.messages.reduce((a, b) => (b.dateMs > a.dateMs ? b : a), t.messages[0]!);
      const body = bodies.has(t.row.accountId) ? (newest?.bodyText ?? "") : null;
      return { from: fromOf(t.row), subject: t.row.subject, body };
    },
  };
  LAB.set(engine, lab);

  // Your own moves, timed, so an agent's later-applied request or Undo leaves them be.
  const applyOp = engine.applyOp.bind(engine);
  engine.applyOp = async (input) => {
    if (MOVES.has(input.kind)) for (const id of input.threadIds) youMoved(id);
    return applyOp(input);
  };
  const setAside = engine.setAside?.bind(engine);
  if (setAside)
    engine.setAside = async (input) => {
      for (const id of input.threadIds) youMoved(id);
      return setAside(input);
    };
  const listAccounts = engine.listAccounts.bind(engine);
  engine.listAccounts = async () =>
    (await listAccounts()).map((a) => ({ ...a, agentsReadBodies: bodies.has(a.id) }));
  // MV4-12a: Settings → Mail → On this computer's switch.
  engine.setAgentsReadBodies = async (accountId, on) => {
    if (on) bodies.add(accountId);
    else bodies.delete(accountId);
  };

  engine.agentActions = async (input) => {
    const threadId = input?.threadId;
    const live = applied.filter((a) => !a.undone);
    const actions = threadId
      ? live.filter((a) => a.threadId === threadId)
      : live.filter((a) => !seen.has(a.id));
    return {
      actions: actions.map(strip).sort((a, b) => a.askedAtMs - b.askedAtMs),
      seenAtMs,
    };
  };
  engine.markAgentActionsSeen = async (ids) => {
    for (const id of ids) seen.add(id);
    seenAtMs = now();
  };
  engine.undoAgentActions = async (ids) => {
    const undone: string[] = [];
    for (const a of applied) {
      const t = threads.get(a.threadId);
      if (!ids.includes(a.id) || a.undone || !t) continue;
      if ((moved.get(a.threadId)?.seq ?? -1) > a.seq) continue;
      undoKind(a, t, threads);
      a.undone = true;
      undone.push(a.id);
    }
    d.touched(applied.filter((a) => undone.includes(a.id)).map((a) => a.threadId));
    return { undone };
  };

  // The lab's queue as Mail opens: what was seen before, then what waits.
  const world = v4AgentLab(now(), d.scenario);
  for (const m of world.movedByYou) {
    const t = threads.get(m.threadId);
    if (t) t.row.setAsideAtMs = m.atMs;
    youMoved(m.threadId, m.atMs);
  }
  pending.push(...world.seen);
  lab.drain();
  for (const a of applied) seen.add(a.id);
  seenAtMs = world.seenAtMs;
  pending.push(...world.queued);
  lab.drain();
  return lab;
}
