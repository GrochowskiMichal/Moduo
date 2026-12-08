// "Link to {project}" (call 169): mail from a company domain that is already tied to a
// project (another email from that domain links to it, or a contact at that domain is
// its client) offers that project once, quietly, in the right panel. `l` then ↵ links it
// through the usual link picker; it is never linked on its own. Never for a free mail
// provider's domain (G1's list). Several projects: the most recent only.
//
// Everything it reads is already in memory: the row flags' one batched link read per
// list window (`publishLinkedProjects`, beside the tasks in ui/mail-page-wiring.ts),
// the cloud refs' senders, Tasks' projects and Contacts. No read of its own.

import { useMemo, useState, useSyncExternalStore } from "react";

import type { MentionCandidate } from "../../spine/mention";
import type { SpineEntity } from "../commands/spine";
import { isCompanyDomain } from "./grouped-senders";
import { isOwnDomain } from "./panel-model";
import { readPerson, writePerson } from "./person-key";

export type ProjectHint = { id: string; label: string };

export type ProjectFacts = {
  label: string;
  clientContactId?: string | null;
  clientCompanyId?: string | null;
  atMs: number;
  /** Archived or finished projects aren't offered. */
  open: boolean;
};

/** What the suggestion is drawn from, all already loaded. */
export type ProjectSources = {
  /** Linked emails: their sender and the projects each links to, with when. */
  linked: readonly { from: string; projects: readonly { id: string; atMs: number }[] }[];
  /** Tasks' projects: name, client (a contact or a company) and when it last changed. */
  projects: ReadonlyMap<string, ProjectFacts>;
  /** Contacts with their addresses and company. */
  contacts: readonly { id: string; emails: readonly string[]; companyId: string | null }[];
};

/** "fjordline.example" from "ana@fjordline.example", lower-cased; "" without one. */
export function domainOf(email: string): string {
  return email.trim().toLowerCase().split("@")[1] ?? "";
}

/** The contacts and companies at the domain: whose client a project is. */
function clientsAt(domain: string, contacts: ProjectSources["contacts"]) {
  const people = contacts.filter((c) => c.emails.some((e) => domainOf(e) === domain));
  return {
    contacts: new Set(people.map((c) => c.id)),
    companies: new Set(people.flatMap((c) => (c.companyId ? [c.companyId] : []))),
  };
}

/** The project to offer for mail from `email`, or null. */
export function suggestProject(email: string, s: ProjectSources): ProjectHint | null {
  const domain = domainOf(email);
  if (!domain || !isCompanyDomain(email)) return null;
  const found: (ProjectHint & { atMs: number })[] = [];
  const add = (id: string, atMs: number) => {
    const p = s.projects.get(id);
    if (p?.open) found.push({ id, label: p.label, atMs });
  };
  for (const l of s.linked) {
    if (domainOf(l.from) === domain) for (const p of l.projects) add(p.id, p.atMs);
  }
  const clients = clientsAt(domain, s.contacts);
  for (const [id, p] of s.projects) {
    const theirs =
      (!!p.clientContactId && clients.contacts.has(p.clientContactId)) ||
      (!!p.clientCompanyId && clients.companies.has(p.clientCompanyId));
    if (theirs) add(id, p.atMs);
  }
  const best = found.sort((a, b) => b.atMs - a.atMs)[0];
  return best ? { id: best.id, label: best.label } : null;
}

// ── The projects each read thread links to (the row flags' read publishes them) ──

export type LinkedProjects = Readonly<Record<string, readonly { id: string; atMs: number }[]>>;

type State = { workspaceId: string | null; linked: LinkedProjects };

/** Senders of the refs made this session (the cloud refs' list loads once). */
const sessionSenders = new Map<string, string>();
const senderKey = (workspaceId: string, threadId: string) => `${workspaceId}:${threadId}`;

/** A ref made this session (a gesture on an email): its sender, so a link made now
 *  feeds the suggestion before the refs are read again. */
export function noteRefSender(workspaceId: string, threadId: string, from: string | null): void {
  if (from) sessionSenders.set(senderKey(workspaceId, threadId), from.toLowerCase());
}
let state: State = { workspaceId: null, linked: {} };
const listeners = new Set<() => void>();

/** One window's answer: its threads' projects replaced (none: dropped), others kept. */
export function publishLinkedProjects(
  workspaceId: string,
  threadIds: readonly string[],
  answer: LinkedProjects,
): void {
  const base = state.workspaceId === workspaceId ? state.linked : {};
  const next: Record<string, readonly { id: string; atMs: number }[]> = { ...base };
  let changed = state.workspaceId !== workspaceId;
  for (const id of threadIds) {
    const got = answer[id] ?? [];
    const had = next[id];
    if (got.length === 0 && !had) continue;
    if (had && had.length === got.length && had.every((p, i) => p.id === got[i]?.id)) continue;
    if (got.length) next[id] = got;
    else delete next[id];
    changed = true;
  }
  if (!changed) return;
  state = { workspaceId, linked: next };
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const read = () => state;
const NONE: LinkedProjects = {};

/** The projects each read thread links to, in this workspace. */
export function useLinkedProjects(workspaceId: string | null): LinkedProjects {
  const s = useSyncExternalStore(subscribe, read, read);
  return workspaceId && s.workspaceId === workspaceId ? s.linked : NONE;
}

export function resetLinkedProjectsForTest(): void {
  state = { workspaceId: null, linked: {} };
  dismissed.clear();
  sessionSenders.clear();
}

/** A Tasks project as the suggestion reads it. */
type ProjectRow = {
  id: string;
  name: string;
  isSystem: boolean;
  status?: string | null;
  archivedAt?: string | null;
  deletedAt?: string | null;
  clientContactId?: string | null;
  clientCompanyId?: string | null;
  updatedAt: string;
};

/** The page's suggestion source: the read threads' projects joined with the cloud refs'
 *  senders, Tasks' projects and Contacts. */
export function useProjectSuggest(
  workspaceId: string | null,
  input: {
    refs: readonly { threadKey: string; fromAddr: string | null }[];
    projects: readonly ProjectRow[];
    contacts: readonly { id: string; emails: readonly string[]; companyId?: string | null }[];
  },
): (email: string) => ProjectHint | null {
  const linkedByThread = useLinkedProjects(workspaceId);
  const { refs, projects, contacts } = input;
  return useMemo(() => {
    const from = new Map(refs.map((r) => [r.threadKey, r.fromAddr ?? ""] as const));
    const senderOf = (threadId: string) =>
      from.get(threadId) || sessionSenders.get(senderKey(workspaceId ?? "", threadId)) || "";
    const sources: ProjectSources = {
      linked: Object.entries(linkedByThread).map(([threadId, list]) => ({
        from: senderOf(threadId),
        projects: list,
      })),
      projects: new Map(
        projects.map((p) => [
          p.id,
          {
            label: p.name,
            clientContactId: p.clientContactId,
            clientCompanyId: p.clientCompanyId,
            atMs: Date.parse(p.updatedAt) || 0,
            open: !p.isSystem && !p.archivedAt && !p.deletedAt && p.status !== "done",
          },
        ]),
      ),
      contacts: contacts.map((c) => ({
        id: c.id,
        emails: c.emails,
        companyId: c.companyId ?? null,
      })),
    };
    return (email: string) => suggestProject(email, sources);
  }, [workspaceId, linkedByThread, refs, projects, contacts]);
}

// ── In the panel ──

/** Suggestions put away with "Not now", by workspace, domain and project: kept on this
 *  device per signed-in person (person-key.ts), as grouped senders are. */
const DISMISSED_KEY = "moduo:mail:link-suggest-dismissed";
const dismissed = new Map<string, Set<string>>();

function dismissedFor(userId: string | null): Set<string> {
  const who = userId ?? "";
  let got = dismissed.get(who);
  if (!got) {
    const raw = readPerson(DISMISSED_KEY, userId);
    got = new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : []);
    dismissed.set(who, got);
  }
  return got;
}

/**
 * The suggestion for the email on show: none with no email open (the first row Contact
 * may show isn't one), while writing, for an automated sender or your own domain, once
 * the email links to a project, or after "Not now" for that domain and project.
 */
export function useLinkSuggestion(x: {
  userId: string | null;
  workspaceId: string | null;
  threadId: string | null;
  email: string | null;
  automated: boolean;
  /** Your own addresses: mail from your own domain is your team's, never offered. */
  self: readonly string[];
  /** The email's own links name a project. */
  linked: boolean;
  suggest: ((email: string) => ProjectHint | null) | undefined;
}): { hint: ProjectHint | null; dismiss: () => void } {
  const [, redraw] = useState(0);
  // The row flags' read may know of the email's project before its own links arrive.
  const read = useLinkedProjects(x.workspaceId);
  const linked = x.linked || !!(x.threadId && read[x.threadId]?.length);
  const ours = !!x.email && isOwnDomain(x.email, x.self);
  const open = !!x.threadId && !x.automated && !linked && !ours;
  const hint = open && x.email && x.suggest ? x.suggest(x.email) : null;
  const key = hint && x.email ? `${x.workspaceId ?? ""}:${domainOf(x.email)}:${hint.id}` : null;
  const gone = dismissedFor(x.userId);
  return {
    hint: key && !gone.has(key) ? hint : null,
    dismiss: () => {
      if (!key) return;
      gone.add(key);
      writePerson(DISMISSED_KEY, x.userId, [...gone]);
      redraw((n) => n + 1);
    },
  };
}

/** The link picker's list with the suggested project first (and not again below). */
export function withSuggested(
  list: MentionCandidate[],
  suggested: SpineEntity | null | undefined,
): MentionCandidate[] {
  if (!suggested) return list;
  const same = (c: MentionCandidate) =>
    c.kind === "entity" && c.ref.type === suggested.type && c.ref.id === suggested.id;
  const lead: MentionCandidate = {
    kind: "entity",
    ref: { type: suggested.type, id: suggested.id },
    label: suggested.label || "Project",
    icon: "project",
  };
  return [lead, ...list.filter((c) => !same(c))];
}
