// Leave from a sidebar row (call 12's follow-up): a private channel asks
// first, because only a manager can add you back; a public one leaves at once
// with Undo (./sidebar-actions.ts).

import { type ReactNode, useCallback, useState } from "react";

import { ConfirmDialog } from "../dialogs/channel-dialogs";

export function useLeaveConfirm(): {
  ask: (name: string, leave: () => void) => void;
  dialog: ReactNode;
} {
  const [pending, setPending] = useState<{ name: string; leave: () => void } | null>(null);
  const ask = useCallback((name: string, leave: () => void) => setPending({ name, leave }), []);
  const dialog = (
    <ConfirmDialog
      open={!!pending}
      onOpenChange={(open) => {
        if (!open) setPending(null);
      }}
      slot="leave-private-dialog"
      title={`Leave ${pending?.name ?? "the channel"}?`}
      body="It's private: only a manager can add you back."
      action="Leave"
      destructive
      onConfirm={() => {
        pending?.leave();
        setPending(null);
      }}
    />
  );
  return { ask, dialog };
}
