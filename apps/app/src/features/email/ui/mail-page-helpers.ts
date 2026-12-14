// Small pieces of `MailPage` that need none of its state (moved out of `mail-page.tsx`).

import { useMemo } from "react";

import type { MailEngine, MailThreadRow } from "@/lib/runtime.types.mail-engine";

import type { MailSpineCommands } from "../commands/spine";
import type { ComposeKind } from "../compose/session";
import type { MailKeyId } from "../keys";
import type { MailStore } from "../store/mail-store";
import type { MailPageProps } from "./mail-page-types";

export const COMPOSE_INTENTS: Partial<Record<MailKeyId, ComposeKind>> = {
  "email.compose": "new",
  "email.reply": "reply",
  "email.reply-all": "reply-all",
  "email.forward": "forward",
};

/** A stable default, so the who-card's lookup (and v4's Contact read) keeps its identity. */
export const NO_CONTACTS: { name: string; email: string }[] = [];

/** Changes whenever the Outbox or Drafts places may need a re-read. */
export const selPlaceKey = (s: ReturnType<MailStore["getState"]>) =>
  `${s.threadsVersion}:${s.counts?.outbox ?? 0}`;

/** The side panel's Today view: only with the spine (its drops and tasks need it). */
export function todayView<T>(spine: MailSpineCommands | null, today: T): T | null {
  return spine ? today : null;
}

/** An action on the open thread, absent with none open. */
export function forThread(threadId: string | null, act: (threadId: string) => void) {
  return threadId ? () => act(threadId) : undefined;
}

/** A known display name for an address (contacts, correspondents, the open thread). */
export function knownName(
  email: string,
  lists: readonly (readonly { name: string; email: string }[] | undefined)[],
): string | null {
  for (const list of lists) {
    const hit = list?.find((p) => p.name && p.email.toLowerCase() === email);
    if (hit) return hit.name;
  }
  return null;
}

/** Rule and custom-tab names for "Why is this in {Tab}?" (MV-9). */
export function useWhyNames(
  rules: MailPageProps["rules"],
  customTabs: MailPageProps["customTabs"],
) {
  return useMemo(() => ({ rules: rules ?? [], customTabs: customTabs ?? [] }), [rules, customTabs]);
}

/** v4's first run: no account, once the store has loaded (MV4-13). */
export const firstRun = (store: MailStore) =>
  store.getState().accounts.length === 0 && store.getState().counts !== null;

/**
 * The Subscriptions place's rows, newest first: v4 counts what you opened across all your
 * mail (MV4-9), All Mail where the account has one (Gmail), the Inbox and Archive
 * everywhere, merged by conversation (E7). Null when nothing could be read.
 */
export async function readSubscriptions(
  engine: MailEngine,
  v4: boolean,
): Promise<MailThreadRow[] | null> {
  const read = (role: "all" | "inbox" | "archive") =>
    engine.listThreads({
      view: { kind: "unified", role },
      tab: { kind: "newsletters" },
      limit: 500,
    });
  const reads = await Promise.allSettled(
    v4 ? [read("all"), read("inbox"), read("archive")] : [read("inbox")],
  );
  const pages = reads.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  if (pages.length === 0) return null;
  const byId = new Map<string, MailThreadRow>();
  for (const page of pages)
    for (const r of page.rows) if (!byId.has(r.threadId)) byId.set(r.threadId, r);
  return [...byId.values()].sort((a, b) => b.lastDateMs - a.lastDateMs).slice(0, 500);
}
