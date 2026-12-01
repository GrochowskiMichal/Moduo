// A triage action the server turned down (specs/mail-v4.md §11; 2a:bar-toasterr): one
// toast, "Couldn't move 3 conversations. Google didn't answer." with Retry, in place of
// today's failed-actions bar (no v4 frame draws the bar). Ops already failed when Mail
// opens get one toast together; each later failure gets its own. Idle while v4 is off.

import type { MailOpKind } from "@contracts/mail";
import { useEffect, useRef } from "react";
import { toast } from "sonner";

import type { MailAccount, MailEngine, MailOpRecord } from "@/lib/runtime.types.mail-engine";
import { type ToastPlacement, useToastPlacementOwner } from "@/lib/toast-placement";

import type { MailStore } from "../store/mail-store";
import { useMailStore } from "../store/use-mail-store";
import { KEYED_TOAST } from "../ui/mail-toast";
import { failProvider } from "./send-failed-banner";

/** Mail's failed-action toasts share one id: the latest replaces the last. */
export const MAIL_OP_FAILED_TOAST = "mail-op-failed";

/** What couldn't happen, `{n}` standing for "3 conversations" (else it follows the verb). */
const VERB: Partial<Record<MailOpKind, string>> = {
  done: "mark {n} done",
  undone: "move {n} back to the Inbox",
  delete: "delete",
  restore: "restore",
  snooze: "snooze",
  unsnooze: "unsnooze",
  spam: "mark {n} as spam",
  not_spam: "mark {n} as not spam",
  pin: "pin",
  unpin: "unpin",
  mark_read: "mark {n} as read",
  mark_unread: "mark {n} as unread",
  mute: "mute",
  unmute: "unmute",
  label_add: "label",
  label_remove: "unlabel",
  block_sender: "block the sender of",
};

/** "Couldn't move 3 conversations. Google didn't answer." */
export function opFailedText(ops: readonly MailOpRecord[], provider: string): string {
  const kinds = new Set(ops.map((o) => o.kind));
  const only = kinds.size === 1 ? [...kinds][0]! : null;
  const verb = (only && VERB[only]) ?? "move";
  const n = new Set(ops.flatMap((o) => o.threadIds)).size;
  const what = `${n} conversation${n === 1 ? "" : "s"}`;
  const action = verb.includes("{n}") ? verb.replace("{n}", what) : `${verb} ${what}`;
  const raw = ops[ops.length - 1]?.lastError?.trim().replace(/\.$/, "") ?? "";
  const quiet = !raw || /answer|time ?out|timed out|unreachable|network/i.test(raw);
  return quiet
    ? `Couldn't ${action}. ${provider} didn't answer.`
    : `Couldn't ${action}. ${provider} said: ${raw}.`;
}

/** Mail v4's toasts: one at a time, above the bar's centre, clear of the panel toggles
 *  (§11, B5). */
const MAIL_V4_TOASTS: ToastPlacement = {
  id: "mail-v4",
  position: "bottom-center",
  bottom: "calc(var(--bar-h) + var(--panel-gap))",
  visible: 1,
};

/** Mail v4's toast rules while the page shows: where they sit, and failed actions. */
export function useV4Toasts(a: {
  enabled: boolean;
  store: MailStore;
  engine: MailEngine | null;
  accounts: readonly MailAccount[];
  retry: (opIds: string[]) => void;
}) {
  useToastPlacementOwner(a.enabled ? MAIL_V4_TOASTS : null);
  const failedOps = useMailStore((s) => s.failedOps, a.store);
  useV4OpFailedToast({ ...a, failedOps });
}

/** Failures already toasted, by op and attempt: a remount doesn't repeat them, a Retry
 *  that fails again toasts again. */
const toasted = new Set<string>();
const failureKey = (o: MailOpRecord) => `${o.opId}:${o.attempts}`;

function useV4OpFailedToast(a: {
  enabled: boolean;
  engine: MailEngine | null;
  accounts: readonly MailAccount[];
  failedOps: readonly MailOpRecord[];
  retry: (opIds: string[]) => void;
}) {
  const live = useRef(a);
  useEffect(() => {
    live.current = a;
  });
  const { enabled, engine, failedOps } = a;
  useEffect(() => {
    if (!enabled) return;
    const fresh = failedOps.filter((o) => !toasted.has(failureKey(o)));
    if (fresh.length === 0) return;
    for (const o of fresh) toasted.add(failureKey(o));
    const first = fresh[0]!.threadIds[0];
    void (first && engine ? engine.getThread(first) : Promise.resolve(null)).then(
      (thread) => {
        const account = live.current.accounts.find((x) => x.id === thread?.row.accountId);
        const ids = fresh.map((o) => o.opId);
        toast.warning(opFailedText(fresh, failProvider(account?.provider)), {
          id: MAIL_OP_FAILED_TOAST,
          className: KEYED_TOAST,
          action: { label: "Retry", onClick: () => live.current.retry(ids) },
        });
      },
      () => {},
    );
  }, [enabled, engine, failedOps]);
}
