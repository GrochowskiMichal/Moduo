// Mail v4's Display (specs/mail-v4.md §2, Assumption 11): Layout (Full or Split),
// Inbox (Tabs, Sections, Cards, Simple list) and Density, remembered per person
// in Mail's behavior prefs (`user_preferences.email.behavior`, an open blob: no
// migration). A change applies at once (the mail store), is mirrored for the
// next launch and pushed to the account as Settings → Mail does.

import { useCallback } from "react";

import { getSyncMeta, nowIso, pushDomain, setSyncMeta } from "@/lib/prefs-sync";

import { useAuth } from "../../../providers/auth-provider";
import {
  type MailBehavior,
  type MailDensity,
  type MailInboxLayout,
  type MailLayout,
  sanitizeMailBehavior,
  writeMailBehavior,
} from "../engine/behavior";
import { readEmailPrefs, sanitizeEmailPrefs, writeEmailPrefs } from "../prefs";
import type { MailStore } from "../store/mail-store";
import { useMailStore } from "../store/use-mail-store";

export type MailDisplay = { layout: MailLayout; inbox: MailInboxLayout; density: MailDensity };

/** Saves a Display change for this person and pushes it to their account. */
export function saveMailDisplay(userId: string | null, patch: Partial<MailBehavior>): void {
  const key = userId ?? "anon";
  const prev = readEmailPrefs(key);
  const next = sanitizeEmailPrefs({ ...prev, behavior: { ...prev.behavior, ...patch } });
  writeEmailPrefs(key, next);
  const updatedAt = nowIso();
  setSyncMeta("email", { userId, updatedAt, dirty: true });
  if (!userId) return;
  void pushDomain("email", next as unknown as Record<string, unknown>, updatedAt).then((res) => {
    if (getSyncMeta("email").updatedAt !== updatedAt) return;
    setSyncMeta("email", { userId, updatedAt, dirty: res.kind === "failed" });
  });
}

/** The person's Display and its setter. */
export function useMailDisplay(
  store: MailStore,
): [MailDisplay, (patch: Partial<MailDisplay>) => void] {
  const layout = useMailStore((s) => s.behavior.layout, store);
  const inbox = useMailStore((s) => s.behavior.inbox, store);
  const density = useMailStore((s) => s.behavior.density, store);
  const { userId } = useAuth();
  const set = useCallback(
    (patch: Partial<MailDisplay>) => {
      const behavior = sanitizeMailBehavior({ ...store.getState().behavior, ...patch });
      store.setState({ behavior });
      writeMailBehavior(behavior);
      saveMailDisplay(userId, patch);
    },
    [store, userId],
  );
  return [{ layout, inbox, density }, set];
}
