// Mail's spine gestures with their toasts (MR-14, AC33; DF-5's one undo grammar): `t`
// with "Also mark the email Done", and every other gesture's Undo. Split out of
// `mail-page.tsx` so the page stays under the ratchet's size.

import { toast } from "sonner";

import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";
import { undoToast } from "@/lib/undo-toast";

import type { MailSpineCommands, SpineResult } from "../commands/spine";
import { bumpThreadLinks } from "../reader/thread-links";
import { KEYED_TOAST } from "./mail-toast";

export const errText = (e: unknown, fallback: string) =>
  e instanceof Error && e.message ? e.message : fallback;

/**
 * `t` convert with the undo toast plus "Also mark done": Done chains onto the
 * convert's plan, and the follow-up toast's one Undo reverts both (AC33).
 */
export async function runConvert(
  spine: MailSpineCommands,
  row: MailThreadRow,
  onMade?: (taskId: string | null) => void,
) {
  let res: SpineResult;
  try {
    res = await spine.convert(row);
  } catch (e) {
    toast.error(errText(e, "That didn't go through. Nothing was changed."));
    return;
  }
  // The reader's chips and the side panel's Task view show the new task (MV-8, §10).
  bumpThreadLinks();
  onMade?.(res.plan?.taskId ?? null);
  const undo = () => void res.undo().then(bumpThreadLinks, () => {});
  undoToast("Task created", {
    onUndo: undo,
    // One at a time, like the triage toast: the newest task's replaces the last.
    id: "mail-task",
    className: KEYED_TOAST,
    // A button with its key, like Undo (specs/mail-improve.md AC13).
    link: {
      label: "Also mark the email Done",
      keyHint: "e",
      onClick: () =>
        void spine.alsoDone(res, row).then(
          (ok) => ok && undoToast("Task created and marked done", { onUndo: undo }),
          (e) => toast.error(errText(e, "Couldn't mark it done.")),
        ),
    },
  });
}

/** Runs a spine gesture with the one undo grammar (DF-5); the reader's chips re-read. */
export async function runGesture(label: string, run: () => Promise<{ undo: () => Promise<void> }>) {
  try {
    const res = await run();
    bumpThreadLinks();
    undoToast(label, { onUndo: () => void res.undo().then(bumpThreadLinks, () => {}) });
  } catch (e) {
    toast.error(errText(e, "That didn't go through. Nothing was changed."));
  }
}
