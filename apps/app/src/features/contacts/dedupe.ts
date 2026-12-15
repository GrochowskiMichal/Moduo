// Contacts module — duplicate detection. Wave 1, block CO-x.
//
// Pure, side-effect-free heuristics for surfacing likely-duplicate contacts in
// the directory ("Needs attention" widget / merge flow). Two signals, in order
// of confidence:
//   1. shared normalized email — strong; an email is a near-unique identity key.
//   2. shared normalized name  — weaker; only applied to contacts that the email
//      pass did not already cluster, so a person isn't flagged twice.
//
// No React, no I/O. Model types are type-only imports so this stays tree-shakeable
// and trivially unit-testable (vitest, no path-alias resolution needed).

import type { Company, Contact } from "./model";

/**
 * A cluster of contacts judged likely to be the same person.
 * - `reason` — which signal grouped them (email is preferred over name).
 * - `key`    — the normalized value the group hangs off (the lowercased email or
 *   collapsed name); also the stable sort key for deterministic output.
 * - `contactIds` — the distinct member ids (>= 2), in first-seen order.
 */
export type DuplicateGroup = {
  reason: "email" | "name";
  key: string;
  contactIds: string[];
};

/** What the new-contact modal probes against the loaded directory (FX-6 AC9). */
export type ContactProbe = { email?: string | null; name?: string | null };

/** Lowercase + trim a single value; blanks normalize to "". */
function normalizeEmail(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

/** Lowercase, trim, and collapse internal whitespace runs to one space. */
function normalizeName(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

/** All normalized, non-blank emails on a contact (scalar fast-path + channels). */
function contactEmails(contact: Contact): string[] {
  const raw = [contact.email, ...(contact.emails ?? []).map((c) => c.value)];
  const seen = new Set<string>();
  for (const value of raw) {
    const norm = normalizeEmail(value);
    if (norm) seen.add(norm);
  }
  return [...seen];
}

/**
 * Find likely-duplicate clusters across `contacts`.
 *
 * Pass 1 (email): union contacts that share any normalized email. Each resulting
 * cluster of >= 2 distinct ids becomes an `email` group, keyed by the
 * lexicographically smallest email in the cluster (stable + deterministic).
 *
 * Pass 2 (name): among contacts NOT already in an email cluster, group by
 * normalized name; clusters of >= 2 distinct ids become `name` groups.
 *
 * Output is sorted by `key`. Blank emails/names are ignored.
 */
export function findDuplicateGroups(contacts: Contact[]): DuplicateGroup[] {
  // --- Pass 1: email — union-find over contacts sharing an email. ---
  // parent[id] -> representative id in its connected component.
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    // Path-compress so repeated finds stay cheap.
    let cur = id;
    while (parent.get(cur) !== root) {
      const next = parent.get(cur)!;
      parent.set(cur, root);
      cur = next;
    }
    return root;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  // Seed every contact, then union all sharing a normalized email.
  const emailToFirstId = new Map<string, string>();
  for (const contact of contacts) {
    if (!parent.has(contact.id)) parent.set(contact.id, contact.id);
    for (const email of contactEmails(contact)) {
      const prior = emailToFirstId.get(email);
      if (prior === undefined) emailToFirstId.set(email, contact.id);
      else union(prior, contact.id);
    }
  }

  // Collect components, preserving first-seen member order. Track the smallest
  // email per component to use as the deterministic group key.
  const componentMembers = new Map<string, string[]>(); // root -> ids
  const componentEmails = new Map<string, string[]>(); // root -> emails
  for (const contact of contacts) {
    const emails = contactEmails(contact);
    if (emails.length === 0) continue; // no email signal — defer to name pass
    const root = find(contact.id);
    const members = componentMembers.get(root) ?? [];
    if (!members.includes(contact.id)) members.push(contact.id);
    componentMembers.set(root, members);
    const seenEmails = componentEmails.get(root) ?? [];
    for (const email of emails) if (!seenEmails.includes(email)) seenEmails.push(email);
    componentEmails.set(root, seenEmails);
  }

  const groups: DuplicateGroup[] = [];
  const groupedByEmail = new Set<string>(); // ids already claimed by an email group
  for (const [root, members] of componentMembers) {
    if (members.length < 2) continue; // need >= 2 distinct ids to be a duplicate
    const emails = componentEmails.get(root) ?? [];
    const key = [...emails].sort()[0]!; // smallest email = stable key
    groups.push({ reason: "email", key, contactIds: members });
    for (const id of members) groupedByEmail.add(id);
  }

  // --- Pass 2: name — only over contacts the email pass left untouched. ---
  const nameToIds = new Map<string, string[]>();
  for (const contact of contacts) {
    if (groupedByEmail.has(contact.id)) continue;
    const name = normalizeName(contact.name);
    if (!name) continue; // ignore blank names
    const ids = nameToIds.get(name) ?? [];
    if (!ids.includes(contact.id)) ids.push(contact.id);
    nameToIds.set(name, ids);
  }
  for (const [name, ids] of nameToIds) {
    if (ids.length < 2) continue;
    groups.push({ reason: "name", key: name, contactIds: ids });
  }

  // Deterministic output: sort by key (then reason as a tiebreak for stability).
  groups.sort((a, b) =>
    a.key === b.key ? a.reason.localeCompare(b.reason) : a.key < b.key ? -1 : 1,
  );
  return groups;
}

/**
 * Probe a new-contact draft against the loaded directory and return the existing
 * contact it likely duplicates (the modal's "Looks like Jane Cooper — Open
 * instead?" warning, FX-6 AC9). An exact email match wins (case-insensitive,
 * scalar OR channel); else an exact normalized-name match. Returns null when the
 * draft has no signal or matches nobody — the warning is informational and never
 * blocks creation. Blank inputs never match.
 */
export function probeDuplicate(input: ContactProbe, contacts: Contact[]): Contact | null {
  const email = normalizeEmail(input.email);
  if (email) {
    const hit = contacts.find((c) => contactEmails(c).includes(email));
    if (hit) return hit;
  }
  const name = normalizeName(input.name);
  if (name) {
    const hit = contacts.find((c) => normalizeName(c.name) === name);
    if (hit) return hit;
  }
  return null;
}

// ── The bar's duplicate guard (search-and-new SN-10, AC30) ────────────────────
// New → Person / Company lists what's already in Contacts as you type, so ↓ ↵ opens it
// instead. It reads only the directory this person loaded (RLS: contacts they can see),
// so it never hints at a teammate's private contact.

/** Lower case, no accents, single spaces: "Łukasz  Żak" and "lukasz zak" compare equal
 *  word by word (ł has no decomposition, so it stays ł on both sides). */
function foldName(value: string | null | undefined): string {
  return normalizeName(value).normalize("NFD").replace(/\p{M}/gu, "");
}

/** Every typed word starts a word of the name ("ann kow" → "Anna Kowalska"). */
function wordsStart(typed: string, name: string): boolean {
  const want = typed.split(" ").filter(Boolean);
  const have = name.split(" ").filter(Boolean);
  return want.length > 0 && want.every((w) => have.some((h) => h.startsWith(w)));
}

/** A typed name must have this many letters before names are compared. */
const MIN_NAME = 2;

/**
 * Rows a new one may duplicate, best first: those its key hits (the same email, the same
 * web domain), then the same name, then names whose words the typed words start.
 */
function rankDuplicates<T extends { name: string; deletedAt: string | null }>(
  rows: readonly T[],
  keyHit: ((row: T) => boolean) | null,
  typedName: string | null | undefined,
  limit: number,
): T[] {
  const name = foldName(typedName);
  const live = rows.filter((r) => !r.deletedAt);
  const out = new Set<T>();
  if (keyHit) for (const r of live.filter(keyHit)) out.add(r);
  if (name.length >= MIN_NAME) {
    for (const r of live) if (foldName(r.name) === name) out.add(r);
    for (const r of live) if (wordsStart(name, foldName(r.name))) out.add(r);
  }
  return [...out].slice(0, limit);
}

/** The people a new contact may duplicate, best first (email, then name). At most `limit`. */
export function findDuplicates(input: ContactProbe, contacts: Contact[], limit = 5): Contact[] {
  const email = normalizeEmail(input.email);
  const hit = email ? (c: Contact) => contactEmails(c).includes(email) : null;
  return rankDuplicates(contacts, hit, input.name, limit);
}

/** What the bar probes a new company with. */
export type CompanyProbe = { name?: string | null; website?: string | null };

/** "https://www.Acme.com/about" → "acme.com"; null when it isn't a web address. */
export function siteDomain(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim().toLowerCase();
  if (!raw || raw.includes("@")) return null;
  const host = raw
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#:]/)[0];
  return host && /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(host) ? host : null;
}

/** A company's web domains: its website's and its email domains. */
function companyDomains(company: Company): string[] {
  const out = company.domains.map((d) => siteDomain(d) ?? d.trim().toLowerCase());
  const own = siteDomain(company.website);
  if (own) out.push(own);
  return out.filter(Boolean);
}

/** The companies a new one may duplicate, best first (web domain, then name). At most `limit`. */
export function findCompanyDuplicates(
  input: CompanyProbe,
  companies: Company[],
  limit = 5,
): Company[] {
  const domain = siteDomain(input.website);
  const hit = domain ? (c: Company) => companyDomains(c).includes(domain) : null;
  return rankDuplicates(companies, hit, input.name, limit);
}
