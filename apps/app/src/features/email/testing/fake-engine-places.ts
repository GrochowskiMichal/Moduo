// MV4-9: Mail v4's places on the fixture engine (the `v4` world only), standing in for
// the engine lane until the real engine has them: rows say who you wrote to (`to`), where
// they are now (`mailboxRole`) and when they were Done (`doneAtMs`); Follow-ups lists every
// armed reminder, due first; `rowsFor` reads Recently seen's rows; folders you make can be
// created, renamed and deleted (their mail moves to Archive); history comes in with
// `backfill`, and the account says where its mail on this computer begins.

import type { MailMailboxRole } from "@contracts/mail";

import type {
  MailAccount,
  MailMailbox,
  MailOpInput,
  MailThreadRow,
} from "@/lib/runtime.types.mail-engine";

import type { FakeMailEngine, ThreadState } from "./fake-engine";
import { v4FollowUpSuggestions } from "./fake-engine-suggest";

type Folder = { id: string; accountId: string; name: string; members: Set<string> };

/** Mail before this isn't on this computer (2a:places-backfill's "Sep 2023"). */
const FLOOR = new Date(2023, 8, 1).getTime();
/** "Bringing in 2021–2023: 4,120 of 9,800" */
const BRINGING = { done: 4120, total: 9800, fromMs: new Date(2021, 0, 1).getTime() };

export function v4PlacesParts(d: {
  engine: FakeMailEngine;
  threads: Map<string, ThreadState>;
  scenario: ReadonlySet<string>;
  now: () => number;
  touched: (ids: string[]) => void;
  /** Each account's own address (rows you wrote say whom to). */
  own: ReadonlyMap<string, string>;
}) {
  const { engine, threads, scenario } = d;
  const doneAt = new Map<string, number>();
  const folders = new Map<string, Folder>();
  const nw = [...d.own.keys()][0];
  if (nw) {
    addFolder(nw, "Invoices");
    addFolder(nw, "Invoices/2026");
  }

  function addFolder(accountId: string, name: string): Folder {
    const id = `${accountId}:folder:${name.toLowerCase().replace(/\W+/g, "-")}`;
    const f = { id, accountId, name, members: new Set<string>() };
    folders.set(id, f);
    return f;
  }

  /** `v4,recent` (#recent): Dana's proposal Done at 10:51 and Stripe's receipt at 10:12. */
  if (scenario.has("recent")) {
    for (const [id, at] of [
      ["v4:t4", [10, 51]],
      ["v4:n2", [10, 12]],
    ] as const) {
      const t = threads.get(id);
      if (!t) continue;
      t.role = "archive";
      const day = new Date(d.now());
      doneAt.set(id, new Date(day.getFullYear(), day.getMonth(), day.getDate(), ...at).getTime());
    }
  }

  const toOf = (t: ThreadState): MailThreadRow["to"] => {
    const me = d.own.get(t.row.accountId)?.toLowerCase();
    const mine = [...t.messages].reverse().find((m) => m.fromEmail.toLowerCase() === me);
    return mine?.to.map((email) => ({ name: mine.names?.[email] ?? "", email }));
  };
  const decorate = (row: MailThreadRow): MailThreadRow => {
    const t = threads.get(row.threadId);
    if (!t) return row;
    const to = toOf(t);
    return {
      ...row,
      ...(to?.length ? { to } : {}),
      mailboxRole: t.role,
      doneAtMs: doneAt.get(row.threadId) ?? null,
    };
  };
  const folderOf = (id: string) => folders.get(id) ?? null;
  const inFolder = (f: Folder, t: ThreadState) =>
    f.members.has(t.row.threadId) && t.role === "custom" && t.row.snoozedUntilMs === null;
  const sortedRows = (keep: (t: ThreadState) => boolean, by: (r: MailThreadRow) => number) =>
    [...threads.values()]
      .filter(keep)
      .map((t) => decorate({ ...t.row, senders: [...t.row.senders] }))
      .sort((a, b) => by(a) - by(b));

  const list = engine.listThreads.bind(engine);
  engine.listThreads = async (input) => {
    if (input.view.kind === "followups") {
      // Every armed reminder, due first (2a:places-follow lists "Remind Thu" too).
      const rows = sortedRows(
        (t) => t.row.followUpAtMs != null,
        (r) => r.followUpAtMs ?? 0,
      );
      return { rows: rows.slice(0, input.limit), next: null };
    }
    const f = input.view.kind === "mailbox" ? folderOf(input.view.mailboxId) : null;
    if (f) {
      const rows = sortedRows(
        (t) => inFolder(f, t),
        (r) => -r.lastDateMs,
      );
      return { rows: rows.slice(0, input.limit), next: null };
    }
    const page = await list(input);
    return { ...page, rows: page.rows.map(decorate) };
  };

  // Call 163: Follow-ups' Suggested (fake-engine-suggest.ts).
  engine.followUpSuggestions = v4FollowUpSuggestions({ threads, now: d.now, own: d.own, decorate });

  engine.rowsFor = async (ids) =>
    ids.flatMap((id) => {
      const t = threads.get(id);
      return t ? [decorate({ ...t.row, senders: [...t.row.senders] })] : [];
    });

  const boxes = engine.listMailboxes.bind(engine);
  engine.listMailboxes = async (accountId) => {
    const base = await boxes(accountId);
    const mine = [...folders.values()]
      .filter((f) => f.accountId === accountId)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((f): MailMailbox => {
        const rows = [...threads.values()].filter((t) => inFolder(f, t));
        return {
          id: f.id,
          accountId,
          name: f.name.split("/").at(-1) ?? f.name,
          path: f.name,
          role: "custom",
          unread: rows.filter((t) => t.row.unread).length,
          total: rows.length,
        };
      });
    return [...base, ...mine];
  };

  const apply = engine.applyOp.bind(engine);
  engine.applyOp = async (input: MailOpInput) => {
    const f =
      input.kind === "move" && input.args?.mailboxId ? folderOf(input.args.mailboxId) : null;
    const next = f
      ? { ...input, args: { ...input.args, mailboxId: `${f.accountId}:custom` } }
      : input;
    const res = await apply(next);
    // One folder at a time: moving in takes it out of any other folder you made.
    if (f)
      for (const id of input.threadIds) {
        for (const other of folders.values()) other.members.delete(id);
        f.members.add(id);
      }
    if (input.kind === "done") for (const id of input.threadIds) doneAt.set(id, d.now());
    return res;
  };

  engine.createFolder = async ({ accountId, name }) => {
    const f = addFolder(accountId, name.trim());
    d.touched([]);
    return (await engine.listMailboxes(accountId)).find((b) => b.id === f.id)!;
  };
  engine.renameFolder = async ({ mailboxId, name }) => {
    const f = folderOf(mailboxId);
    if (!f || !name.trim()) return;
    const parent = f.name.includes("/") ? `${f.name.slice(0, f.name.lastIndexOf("/"))}/` : "";
    f.name = `${parent}${name.trim()}`;
    d.touched([]);
  };
  engine.deleteFolder = async ({ mailboxId }) => {
    const f = folderOf(mailboxId);
    if (!f) return { moved: 0 };
    const moved = [...threads.values()].filter((t) => inFolder(f, t));
    for (const t of moved) t.role = "archive" satisfies MailMailboxRole;
    folders.delete(mailboxId);
    d.touched(moved.map((t) => t.row.threadId));
    return { moved: moved.length };
  };

  // History: Northwind's mail on this computer starts in Sep 2023; `backfill` (Load more
  // history) brings in 2021–2023, as `v4,backfill` shows it under way.
  const bringing = new Set<string>(scenario.has("backfill") && nw ? [nw] : []);
  const accounts = engine.listAccounts.bind(engine);
  engine.listAccounts = async () =>
    (await accounts()).map((a): MailAccount => {
      if (a.id !== nw) return a;
      const on = bringing.has(a.id);
      return {
        ...a,
        historyFloorMs: FLOOR,
        ...(on
          ? {
              syncState: "backfilling",
              backfillProgress: BRINGING.done / BRINGING.total,
              backfillCounts: BRINGING,
            }
          : {}),
      };
    });
  engine.backfill = async (accountId) => {
    bringing.add(accountId);
    engine.setAccountState(accountId, {
      syncState: "backfilling",
      backfillProgress: BRINGING.done / BRINGING.total,
    });
  };
  engine.cancelBackfill = async (accountId) => {
    bringing.delete(accountId);
    engine.setAccountState(accountId, { syncState: "idle" });
  };
}
