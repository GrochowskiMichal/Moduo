// `t` on a selection (specs/mail-v3.md §6, AC20): one task per picked thread,
// one toast, one Undo that removes them all. A thread that already has a task linked
// is skipped, and the toast says so (P16).

import { toast } from "sonner";

import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";
import { undoToast } from "@/lib/undo-toast";

import { convertEach } from "../commands/convert-many";
import type { MailSpineCommands } from "../commands/spine";

type Spine = Pick<MailSpineCommands, "convert" | "linksFor">;

/** Whether a task is linked already; a read that fails counts as none. */
async function hasTask(spine: Spine, threadId: string): Promise<boolean> {
  const links = await spine.linksFor(threadId).catch(() => []);
  return links.some((l) => l.entity.type === "task");
}

const createdText = (n: number) => (n === 1 ? "Task created" : `${n} tasks created`);
const skippedText = (n: number) => (n === 1 ? "1 already has a task" : `${n} already have a task`);

export async function makeTasks(
  spine: Spine,
  threadIds: readonly string[],
  rowOf: (threadId: string) => Promise<MailThreadRow | null>,
): Promise<void> {
  const rows = (await Promise.all(threadIds.map(rowOf))).filter((r) => r !== null);
  if (rows.length === 0) return;
  const linked = await Promise.all(rows.map((r) => hasTask(spine, r.threadId)));
  const fresh = rows.filter((_, i) => !linked[i]);
  const skipped = rows.length - fresh.length;
  if (fresh.length === 0) {
    toast(skipped === 1 ? "Already has a task" : skippedText(skipped));
    return;
  }
  try {
    const res = await convertEach(spine, fresh);
    const text = createdText(res.count);
    undoToast(skipped > 0 ? `${text}. ${skippedText(skipped)}` : text, {
      onUndo: () => void res.undo(),
    });
  } catch (e) {
    toast.error(
      e instanceof Error && e.message ? e.message : "That didn't go through. Nothing was changed.",
    );
  }
}
