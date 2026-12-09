// Catch up's row in the bottom bar (call 9, prototype round 6 frame 6 "a"):
// Reply R, Done Space, Later H and Open ⏎ inline; Task T, Go to conversation
// and "Done all in this conversation" under More ▾; then "N left, Esc leaves",
// where N counts only what can ping (CF-6).

import type { BottomBarMode } from "@/components/app/bottom-bar-mode";

export type CatchupAction = "reply" | "done" | "task" | "later" | "open" | "go" | "done-all";

export function catchupMode(input: {
  /** Items that can ping (`pingCount`). */
  pings: number;
  /** The selected item's conversation can be opened (not "X removed you"). */
  selectedOpens: boolean;
  run: (action: CatchupAction) => void;
}): BottomBarMode {
  const { pings, selectedOpens, run } = input;
  return {
    id: "chat:catchup",
    label: "Catch up",
    actions: [
      { id: "reply", label: "Reply", keyHint: "R", run: () => run("reply") },
      { id: "done", label: "Done", keyHint: "Space", run: () => run("done") },
      { id: "later", label: "Later", keyHint: "H", run: () => run("later") },
      { id: "open", label: "Open", keyHint: "⏎", run: () => run("open") },
    ],
    // The rarer ones always sit under More ▾ (the bar's `more`, Mail v4's field).
    more: [
      { id: "task", label: "Task", keyHint: "T", run: () => run("task") },
      ...(selectedOpens ? [{ id: "go", label: "Go to conversation", run: () => run("go") }] : []),
      { id: "done-all", label: "Done all in this conversation", run: () => run("done-all") },
    ],
    note: pings > 0 ? `${pings} left, Esc leaves` : "Esc leaves",
  };
}
