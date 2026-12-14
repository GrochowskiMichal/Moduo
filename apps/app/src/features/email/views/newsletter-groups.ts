// Newsletters group by sender (AC25) and the Subscriptions view lists every
// newsletter sender with when they last mailed you (AC29, X6).

import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";

export type SenderGroup = {
  email: string;
  name: string;
  lastDateMs: number;
  unread: number;
  threadIds: string[];
  accountIds: string[];
};

/** The sender a row is grouped under: its newest sender. */
export function rowSender(row: MailThreadRow): { name: string; email: string } | null {
  return row.senders[row.senders.length - 1] ?? null;
}

function addToGroup(g: SenderGroup, row: MailThreadRow, name: string): void {
  if (row.lastDateMs >= g.lastDateMs) {
    g.lastDateMs = row.lastDateMs;
    if (name) g.name = name;
  }
  if (row.unread) g.unread += 1;
  if (!g.threadIds.includes(row.threadId)) g.threadIds.push(row.threadId);
  if (!g.accountIds.includes(row.accountId)) g.accountIds.push(row.accountId);
}

/** Groups newsletter rows by sender, newest sender first. */
export function groupBySender(rows: readonly MailThreadRow[]): SenderGroup[] {
  const by = new Map<string, SenderGroup>();
  for (const row of rows) {
    if (row.tab !== "newsletters") continue;
    const s = rowSender(row);
    if (!s) continue;
    const key = s.email.toLowerCase();
    const g = by.get(key) ?? {
      email: key,
      name: s.name,
      lastDateMs: 0,
      unread: 0,
      threadIds: [],
      accountIds: [],
    };
    addToGroup(g, row, s.name);
    by.set(key, g);
  }
  return [...by.values()].sort(
    (a, b) => b.lastDateMs - a.lastDateMs || a.email.localeCompare(b.email),
  );
}

// ── Grouped senders (specs/mail-v4.md §2, call 7 a) ──────────────────────────
// Any sender, or a whole domain, can be grouped: its conversations fold into one
// row in every inbox layout, at the place of its newest. Computed from the rows
// already loaded, so 300 from one sender stay one row without an engine read.

/** The senders and domains a person grouped (lower-case; domains without "@"). */
export type GroupedSenders = { senders: readonly string[]; domains: readonly string[] };

export const NO_GROUPED_SENDERS: GroupedSenders = { senders: [], domains: [] };

/** The group a row folds into: its newest sender's address, or "@domain"; else null. */
export function groupedKey(row: MailThreadRow, grouped: GroupedSenders): string | null {
  const s = rowSender(row);
  if (!s) return null;
  const email = s.email.trim().toLowerCase();
  if (grouped.senders.includes(email)) return email;
  const domain = email.split("@")[1] ?? "";
  return domain && grouped.domains.includes(domain) ? `@${domain}` : null;
}

/** One grouped sender's conversations, newest first. */
export type GroupedRow = {
  key: string;
  /** The sender's name, or the domain for a domain group. */
  name: string;
  email: string;
  domain: boolean;
  rows: MailThreadRow[];
};

export type FoldedItem = { kind: "row"; row: MailThreadRow } | { kind: "group"; group: GroupedRow };

/**
 * The rows with each grouped sender folded into one item at its newest row's place
 * (rows arrive newest first). A group with one conversation stays a row.
 */
export function foldGroupedSenders(
  rows: readonly MailThreadRow[],
  grouped: GroupedSenders,
): FoldedItem[] {
  if (grouped.senders.length === 0 && grouped.domains.length === 0)
    return rows.map((row) => ({ kind: "row", row }));
  const byKey = new Map<string, GroupedRow>();
  const order: (MailThreadRow | string)[] = [];
  for (const row of rows) {
    const key = groupedKey(row, grouped);
    if (!key) {
      order.push(row);
      continue;
    }
    let g = byKey.get(key);
    if (!g) {
      const s = rowSender(row)!;
      const domain = key.startsWith("@");
      g = {
        key,
        name: domain ? key.slice(1) : s.name || s.email,
        email: s.email,
        domain,
        rows: [],
      };
      byKey.set(key, g);
      order.push(key);
    }
    g.rows.push(row);
  }
  return order.map((x) => {
    if (typeof x !== "string") return { kind: "row", row: x };
    const g = byKey.get(x)!;
    return g.rows.length === 1 ? { kind: "row", row: g.rows[0]! } : { kind: "group", group: g };
  });
}
