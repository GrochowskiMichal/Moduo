// Tasks' welcome (TV-U17, tasks-v3 §16, REPLAN 34), on the first-visit modal
// (AO-10, call 31a, frame M1): the role question once per person, then Tasks'
// three highlights in the first-visit frame, each a short clip recorded from
// the real app with a line or two: (1) above the line is yours, below it is
// shared; (2) line things up in Focus; (3) `@` `#` `/`. Dots, Skip and Next;
// Skip or Esc closes it for good. Quiet: no celebration, no forced steps. The
// state and what opens it are use-tasks-welcome.ts; the highlights are
// features/first-visit/registry.tsx.

import { TASKS_ROLES, type TasksRole } from "@contracts/vocabularies";

import { Button } from "../../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../components/ui/dialog";
import { Eyebrow } from "../../../components/ui/eyebrow";
import { useReturnFocus } from "../../../hooks/use-return-focus";
import { FirstVisitModal } from "../../first-visit/first-visit-modal";
import { firstVisitEntry } from "../../first-visit/registry";
import { ROLE_DEFAULTS } from "../onboarding";
import type { TasksWelcome } from "./use-tasks-welcome";

function RoleStep({ onChoose }: { onChoose: (role: TasksRole | null) => void }) {
  return (
    <>
      <DialogHeader>
        <Eyebrow as="p">Welcome to Moduo</Eyebrow>
        <DialogTitle>What will you run in Moduo?</DialogTitle>
        <DialogDescription>
          Your answer sets a few defaults, like where Tasks opens. Nothing is turned on or off.
        </DialogDescription>
      </DialogHeader>
      <ul className="grid grid-cols-2 gap-2" aria-label="What you’ll run">
        {TASKS_ROLES.map((role) => (
          <li key={role}>
            <button
              type="button"
              data-role={role}
              onClick={() => onChoose(role)}
              className="flex w-full flex-col items-start gap-0.5 rounded-md border border-border px-3 py-2 text-left transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <span className="font-sans text-sm text-foreground">{ROLE_DEFAULTS[role].label}</span>
              <span className="font-sans text-xs text-muted-foreground">
                {ROLE_DEFAULTS[role].hint}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <DialogFooter>
        <Button variant="ghost" onClick={() => onChoose(null)}>
          Skip
        </Button>
      </DialogFooter>
    </>
  );
}

export function TasksWelcomeDialog({ welcome }: { welcome: TasksWelcome }) {
  const { roleOpen, chooseRole, visit } = welcome;
  // One opener for the whole welcome: the role question hands over to the
  // highlights, and focus goes back once the last of them closes.
  const returnFocus = useReturnFocus(roleOpen || visit.open);
  const entry = firstVisitEntry("tasks");
  return (
    <>
      <Dialog
        open={roleOpen}
        onOpenChange={(next) => {
          if (next) return;
          // Closing the role question skips it (it's asked once) and ends the
          // welcome for good, as Esc does on the highlights.
          chooseRole(null);
          visit.close();
        }}
      >
        <DialogContent
          data-slot="tasks-welcome"
          className="max-w-xl"
          // Focus the dialog, not its first choice: nothing reads as picked
          // before you pick it (Tab reaches the choices in order).
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement | null)?.focus();
          }}
          onCloseAutoFocus={(event) => {
            // The highlights take over: leave focus to them.
            if (visit.open) event.preventDefault();
            else returnFocus(event);
          }}
        >
          <RoleStep onChoose={chooseRole} />
        </DialogContent>
      </Dialog>
      {entry ? (
        <FirstVisitModal
          entry={entry}
          open={visit.open && !roleOpen}
          index={visit.index}
          onIndexChange={visit.setIndex}
          onClose={visit.close}
          onCloseAutoFocus={returnFocus}
        />
      ) : null}
    </>
  );
}
