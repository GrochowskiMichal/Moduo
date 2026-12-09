// MV4-6: Set aside on the fixture engine, the stand-in for Assumption 8's op until the
// real engine has it (the `v4` world only). Set aside takes conversations out of the
// Inbox and Snoozed with no date; back puts them in the Inbox. Kept on this computer;
// Undo puts the rows back as they were (a snooze it cleared too).

import type { MailOpKind } from "@contracts/mail";

import type { MailEngine, MailThreadRow } from "@/lib/runtime.types.mail-engine";

import type { ThreadState } from "./fake-engine";

/** The ops that take a conversation out of Set aside (one place at a time). */
export const LEAVES_SET_ASIDE = new Set<MailOpKind>(["done", "delete", "spam", "move", "snooze"]);

export function v4AsideParts(d: {
  threads: Map<string, ThreadState>;
  now: () => number;
  windowMs: number;
  touched: (ids: string[]) => void;
  nextOpId: () => string;
}) {
  const ops = new Map<string, Map<string, MailThreadRow>>();
  const setAside: NonNullable<MailEngine["setAside"]> = async ({ threadIds, on }) => {
    const opId = d.nextOpId();
    const before = new Map<string, MailThreadRow>();
    for (const id of threadIds) {
      const t = d.threads.get(id);
      if (!t) continue;
      before.set(id, { ...t.row });
      t.row.setAsideAtMs = on ? d.now() : null;
      if (on) {
        t.row.snoozedUntilMs = null;
        t.row.returnReason = null;
      }
    }
    ops.set(opId, before);
    d.touched([...threadIds]);
    return { opIds: [opId], undoUntilMs: d.now() + d.windowMs };
  };
  /** Undoes a Set aside (or back); false when the op isn't one. */
  const undo = (opId: string): boolean => {
    const before = ops.get(opId);
    if (!before) return false;
    ops.delete(opId);
    for (const [id, row] of before) {
      const t = d.threads.get(id);
      if (t) t.row = { ...row };
    }
    d.touched([...before.keys()]);
    return true;
  };
  /** Gives the engine the verb; `loading` (2a:aside-loading) holds Set aside's page read
   *  (a window's page; the left panel's count reads still answer). */
  const install = (engine: MailEngine, loading: boolean) => {
    engine.setAside = setAside;
    if (!loading) return;
    const list = engine.listThreads.bind(engine);
    engine.listThreads = (input) =>
      input.view.kind === "set_aside" && input.limit > 100 ? new Promise(() => {}) : list(input);
  };
  return { setAside, undo, install };
}
