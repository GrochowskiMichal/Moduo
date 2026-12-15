// The bottom bar's row while messages are picked (Move M, Task T, Note, Delete ⌫): its names
// and keys from the one action list, as a row on several writes them (SN-11, AC36).

import { type BottomBarAction, itemActionRow } from "@/components/app/bottom-bar-mode";

/** What the picked messages allow (a verb is absent when they don't). */
export type ManyVerbs = {
  move?: () => void;
  task?: () => void;
  note?: () => void;
  remove?: () => void;
};

/**
 * The row's actions for what `now` allows. Each reads the picked messages and the verbs
 * again when it runs (`latest`), so an edit or a new callback since the pick isn't frozen
 * in; `after` clears the pick once a task, note or delete is done.
 */
export function selectionRowActions(
  now: ManyVerbs,
  latest: () => ManyVerbs,
  after: () => void,
): BottomBarAction[] {
  const row = (
    action: Parameters<typeof itemActionRow>[1],
    run: () => void,
    opts: { id?: string; disabled?: boolean } = {},
  ) => itemActionRow("message", action, run, { ...opts, on: "row" });
  const thenClear = (run: () => void) => () => {
    run();
    after();
  };
  const actions: BottomBarAction[] = [];
  if (now.move) actions.push(row("move-to", () => latest().move?.(), { id: "move" }));
  if (now.task)
    actions.push(
      row(
        "make-task",
        thenClear(() => latest().task?.()),
        { id: "task" },
      ),
    );
  if (now.note)
    actions.push(
      row(
        "make-note",
        thenClear(() => latest().note?.()),
        { id: "note" },
      ),
    );
  actions.push(
    row(
      "delete",
      thenClear(() => latest().remove?.()),
      { disabled: !now.remove },
    ),
  );
  return actions;
}
