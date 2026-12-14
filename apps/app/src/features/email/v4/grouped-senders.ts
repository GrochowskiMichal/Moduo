// The senders and domains a person grouped (specs/mail-v4.md §2, call 7 a): each
// folds into one row in every inbox layout. Kept on this device, per signed-in person
// (person-key.ts), until Settings gains the `grouped_sender` item kind (Assumption 7, a
// contract + CHECK migration on the engine and server lane); in the v4 fixture world a
// signed-in person starts with GitHub grouped, as `#grouped` draws it. No one signed in:
// nothing grouped, nothing written.

import { useSyncExternalStore } from "react";

import { mailEngineMode, mailFixtureScenario } from "../engine/behavior";
import { type GroupedSenders, NO_GROUPED_SENDERS } from "../views/newsletter-groups";
import { companyKindFor } from "./panel-model";
import { readPerson, writePerson } from "./person-key";

const KEY = "moduo:mail:grouped-senders";

/** The v4 world's GitHub notifications (`#grouped`). */
const V4_GROUPED: GroupedSenders = { senders: ["notifications@github.example"], domains: [] };

function clean(raw: unknown): GroupedSenders {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const list = (v: unknown) =>
    Array.isArray(v)
      ? [
          ...new Set(
            v.filter((x): x is string => typeof x === "string").map((x) => x.trim().toLowerCase()),
          ),
        ]
      : [];
  return { senders: list(r.senders), domains: list(r.domains) };
}

function lab(): boolean {
  return mailEngineMode() === "fixture" && mailFixtureScenario().includes("v4");
}

function read(userId: string): GroupedSenders {
  const raw = readPerson(KEY, userId);
  if (raw) return clean(raw);
  return lab() ? V4_GROUPED : NO_GROUPED_SENDERS;
}

/** Each person's groups as read this session (switching people never mixes them). */
const cache = new Map<string, GroupedSenders>();
const listeners = new Set<() => void>();

export function readGroupedSenders(userId: string | null): GroupedSenders {
  if (!userId) return NO_GROUPED_SENDERS;
  let got = cache.get(userId);
  if (!got) {
    got = read(userId);
    cache.set(userId, got);
  }
  return got;
}

function set(userId: string | null, next: GroupedSenders) {
  if (!userId) return;
  const value = clean(next);
  cache.set(userId, value);
  writePerson(KEY, userId, value);
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useGroupedSenders(userId: string | null): GroupedSenders {
  const get = () => readGroupedSenders(userId);
  return useSyncExternalStore(subscribe, get, get);
}

/** The address is already grouped, alone or with its whole domain. */
export function isGroupedSender(g: GroupedSenders, email: string): boolean {
  const e = email.trim().toLowerCase();
  return g.senders.includes(e) || g.domains.includes(e.split("@")[1] ?? "");
}

/** Group one sender's mail into one row. */
export function groupSenderFor(userId: string | null, email: string): void {
  const g = readGroupedSenders(userId);
  set(userId, { ...g, senders: [...g.senders, email] });
}

/** "Ungroup GitHub": the sender (or its domain group) unfolds. */
export function ungroupFor(userId: string | null, key: string): void {
  const g = readGroupedSenders(userId);
  if (key.startsWith("@"))
    set(userId, { ...g, domains: g.domains.filter((d) => d !== key.slice(1)) });
  else set(userId, { ...g, senders: g.senders.filter((s) => s !== key) });
}

/** The address's domain is a company's, not a free mail provider's (gmail.com, …),
 *  as "Your team" reads it (call 84): only those can be grouped whole (G1). */
export const isCompanyDomain = (email: string) => companyKindFor(email, []) !== null;

/** "Group the whole domain": the sender's group widens to everyone at its domain. */
export function groupDomainFor(userId: string | null, email: string): void {
  const domain = email.trim().toLowerCase().split("@")[1];
  if (!domain || !isCompanyDomain(email)) return;
  const g = readGroupedSenders(userId);
  set(userId, {
    senders: g.senders.filter((s) => s.split("@")[1] !== domain),
    domains: [...g.domains, domain],
  });
}

/** Forgets the session's copies (tests). */
export function resetGroupedSendersForTest(): void {
  cache.clear();
}
