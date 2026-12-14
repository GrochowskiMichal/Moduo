// O4's rows (AO-6, AC13): one address per row, always one empty row at the
// end while the plan has room, a pasted list split into a row per address.
// Pure, so the step's component only wires events to these.

export type InviteRow = {
  /** Stable, so focus stays put when rows come and go. */
  id: string;
  value: string;
  /** The line under the row: invalid, already in, or the server's refusal. */
  error: string | null;
};

let nextId = 0;

export function newRow(value = ""): InviteRow {
  nextId += 1;
  return { id: `invite-row-${nextId}`, value, error: null };
}

/** The same check as the server's (an @ with something either side, no spaces). */
const ADDRESS_RE = /^[^\s@]+@[^\s@]+$/;

export function isAddress(value: string): boolean {
  return ADDRESS_RE.test(value.trim());
}

export function addressKey(value: string): string {
  return value.trim().toLowerCase();
}

export function filledRows(rows: InviteRow[]): InviteRow[] {
  return rows.filter((row) => row.value.trim() !== "");
}

/**
 * The addresses in a pasted text. Commas, semicolons, spaces and line breaks
 * separate them; a list copied from mail ("Anna <anna@x.com>") keeps only the
 * parts with an @. Null when the paste is one plain value, so it types as usual.
 */
export function splitPaste(text: string): string[] | null {
  const parts = text
    .split(/[\s,;]+/)
    .map((part) => part.replace(/^[<("'[]+|[>)"'\]]+$/g, ""))
    .filter(Boolean);
  const addresses = parts.some((part) => part.includes("@"))
    ? parts.filter((part) => part.includes("@"))
    : parts;
  if (addresses.length > 1) return addresses;
  // "Anna <anna@x.com>" pastes as the address alone.
  const only = addresses[0];
  return only && only !== text.trim() && only.includes("@") ? [only] : null;
}

/**
 * Rows with exactly one empty row at the end, while the filled ones leave
 * room (`free`, null for no limit). At the limit the empty row goes away.
 */
export function withEmptyRow(rows: InviteRow[], free: number | null): InviteRow[] {
  const filled = filledRows(rows);
  const last = rows.at(-1);
  const roomLeft = free === null || filled.length < free;
  if (!roomLeft) return filled;
  if (last && last.value.trim() === "") {
    // Keep the trailing empty row's id (it may hold focus); drop other empties.
    return [...filled, last];
  }
  return [...filled, newRow()];
}

/** Typing in a row; typing in the empty row adds the next one. */
export function editRow(
  rows: InviteRow[],
  id: string,
  value: string,
  free: number | null,
): InviteRow[] {
  const edited = rows.map((row) => (row.id === id ? { ...row, value, error: null } : row));
  const isLast = rows.at(-1)?.id === id;
  if (!isLast || value.trim() === "") return edited;
  const filled = filledRows(edited).length;
  if (free !== null && filled >= free) return edited;
  return [...edited, newRow()];
}

/** Leaving a row: an emptied row that isn't the last one goes away. */
export function tidyRows(rows: InviteRow[], free: number | null): InviteRow[] {
  return withEmptyRow(rows, free);
}

/**
 * A pasted list: the row pasted into takes the first address when it's
 * empty, and each other one gets a row after it. Addresses already in the
 * list are skipped, and the list stops at the plan's room.
 */
export function pasteRows(
  rows: InviteRow[],
  id: string,
  addresses: string[],
  free: number | null,
): InviteRow[] {
  const at = rows.findIndex((row) => row.id === id);
  if (at < 0) return rows;
  const seen = new Set(filledRows(rows).map((row) => addressKey(row.value)));
  const fresh: string[] = [];
  for (const address of addresses) {
    const key = addressKey(address);
    if (seen.has(key)) continue;
    seen.add(key);
    fresh.push(address.trim());
  }
  const target = rows[at];
  const before = rows.slice(0, at);
  const after = rows.slice(at + 1);
  const intoTarget = target.value.trim() === "" ? fresh.shift() : undefined;
  const head = [...before, intoTarget ? { ...target, value: intoTarget, error: null } : target];
  const room =
    free === null ? Infinity : Math.max(0, free - filledRows([...head, ...after]).length);
  const added = fresh.slice(0, room).map((address) => newRow(address));
  return withEmptyRow([...head, ...added, ...after], free);
}

/** How many rows a Send would send: filled, not already in, each address once. */
export function sendableCount(
  rows: InviteRow[],
  known: ReadonlySet<string>,
  invited: ReadonlySet<string> = new Set(),
): number {
  const keys = new Set(
    filledRows(rows)
      .map((row) => addressKey(row.value))
      .filter((key) => !known.has(key) && !invited.has(key)),
  );
  return keys.size;
}

/**
 * Before sending: every filled row is an address, or it gets `invalid`; an
 * address already in the workspace gets `alreadyIn`, one already invited
 * `alreadyInvited`, and neither is sent; a second
 * row with the same address goes. Returns
 * the rows with their lines and whether anything blocks the send.
 */
export function checkRows(
  rows: InviteRow[],
  known: ReadonlySet<string>,
  lines: { invalid: string; alreadyIn: string; alreadyInvited: string },
  invited: ReadonlySet<string> = new Set(),
): { rows: InviteRow[]; blocked: boolean; toSend: InviteRow[] } {
  let blocked = false;
  const toSend: InviteRow[] = [];
  // The same address twice is one invite: the later rows go.
  const seen = new Set<string>();
  const unique = rows.filter((row) => {
    if (row.value.trim() === "") return true;
    const key = addressKey(row.value);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const checked = unique.map((row) => {
    if (row.value.trim() === "") return { ...row, error: null };
    if (!isAddress(row.value)) {
      blocked = true;
      return { ...row, error: lines.invalid };
    }
    if (known.has(addressKey(row.value))) return { ...row, error: lines.alreadyIn };
    if (invited.has(addressKey(row.value))) return { ...row, error: lines.alreadyInvited };
    toSend.push(row);
    return { ...row, error: null };
  });
  return { rows: checked, blocked, toSend };
}
