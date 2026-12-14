// Tasks' welcome (TV-U17, tasks-v3 §16, REPLAN 34), on the first-visit modal
// (AO-10, call 31a, frame M1): Tasks' three highlights in the first-visit
// frame, each a short clip recorded from the real app with a line or two:
// (1) above the line is yours, below it is shared; (2) line things up in
// Focus; (3) `@` `#` `/`. Dots, Skip and Next; Skip or Esc closes it for good.
// Quiet: no celebration, no forced steps. The role question moved to
// onboarding's O3 (AO-5, auth-onboarding call 12a): the welcome reads it. The
// state and what opens it are use-tasks-welcome.ts; the highlights are
// features/first-visit/registry.tsx.

import { useReturnFocus } from "../../../hooks/use-return-focus";
import { FirstVisitModal } from "../../first-visit/first-visit-modal";
import { firstVisitEntry } from "../../first-visit/registry";
import type { TasksWelcome } from "./use-tasks-welcome";

export function TasksWelcomeDialog({ welcome }: { welcome: TasksWelcome }) {
  const { visit } = welcome;
  const returnFocus = useReturnFocus(visit.open);
  const entry = firstVisitEntry("tasks");
  if (!entry) return null;
  return (
    <FirstVisitModal
      entry={entry}
      open={visit.open}
      index={visit.index}
      onIndexChange={visit.setIndex}
      onClose={visit.close}
      onCloseAutoFocus={returnFocus}
    />
  );
}
