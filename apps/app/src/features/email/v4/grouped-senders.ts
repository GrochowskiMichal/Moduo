// The senders and domains a person grouped (specs/mail-v4.md §2, call 7 a): each
// folds into one row in every inbox layout. Kept on this device until Settings
// gains the `grouped_sender` item kind (Assumption 7, a contract + CHECK migration on
// the engine and server lane); the v4 fixture world starts with GitHub grouped, as
// `#grouped` draws it.

import { useSyncExternalStore } from "react";

import { mailEngineMode, mailFixtureScenario } from "../engine/behavior";
import { type GroupedSenders, NO_GROUPED_SENDERS } from "../views/newsletter-groups";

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

function read(): GroupedSenders {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) return clean(JSON.parse(raw));
  } catch {
    /* storage disabled: nothing grouped yet */
  }
  return lab() ? V4_GROUPED : NO_GROUPED_SENDERS;
}

let current: GroupedSenders | null = null;
const listeners = new Set<() => void>();

function get(): GroupedSenders {
  current ??= read();
  return current;
}

function set(next: GroupedSenders) {
  current = clean(next);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* storage disabled: this session only */
  }
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useGroupedSenders(): GroupedSenders {
  return useSyncExternalStore(subscribe, get, get);
}

/** Group one sender's mail into one row. */
export function groupSender(email: string): void {
  const g = get();
  set({ ...g, senders: [...g.senders, email] });
}

/** "Ungroup GitHub": the sender (or its domain group) unfolds. */
export function ungroup(key: string): void {
  const g = get();
  if (key.startsWith("@")) set({ ...g, domains: g.domains.filter((d) => d !== key.slice(1)) });
  else set({ ...g, senders: g.senders.filter((s) => s !== key) });
}

/** "Group the whole domain": the sender's group widens to everyone at its domain. */
export function groupDomain(email: string): void {
  const domain = email.trim().toLowerCase().split("@")[1];
  if (!domain) return;
  const g = get();
  set({
    senders: g.senders.filter((s) => s.split("@")[1] !== domain),
    domains: [...g.domains, domain],
  });
}

/** Forgets the device's copy (tests). */
export function resetGroupedSendersForTest(): void {
  current = null;
}
