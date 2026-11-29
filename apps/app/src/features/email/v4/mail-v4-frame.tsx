// Mail v4's frame (MV4-1, design review 1): the shared shell's three cards, as
// Tasks and Notes use it. The left card is Mail's left panel, the centre holds
// today's list and reader side by side, and the right card the side panel's
// views while the panel is open. Resizable like Tasks; the shell's own narrow
// behaviour applies (no Mail-only icon strip): below 1200 px the right card
// hides and the bar's toggle shows it over the reader (call 46 a, MV4-2a).

import type { ReactNode } from "react";
import { toast } from "sonner";

import { FeaturePanelsShell } from "@/components/app/feature-panels-shell";
import type { MailEngine } from "@/lib/runtime.types.mail-engine";

import type { createMailCommands } from "../commands/triage";
import type { MailStore } from "../store/mail-store";
import { useMailStore } from "../store/use-mail-store";
import { MailLeftPanel, type MailLeftPanelProps } from "./mail-left-panel";

/** Below this window width the right card floats over the reader (spec §8, 46 a). */
export const MAIL_RIGHT_OVERLAY_BELOW = 1200;

/** An account's history and folder actions, when the engine has them (MR-14, AC6, MV4-9). */
export function backfillHandlers(
  engine: MailEngine | null,
  commands: ReturnType<typeof createMailCommands>,
): Pick<
  MailLeftPanelProps,
  "onCancelBackfill" | "onLoadHistory" | "onRenameFolder" | "onDeleteFolder"
> {
  // Folders you made (MV4-9): renamed in place and deleted (their mail to Archive) where
  // the engine has the optional methods.
  const rename = engine?.renameFolder;
  const remove = engine?.deleteFolder;
  return {
    onCancelBackfill: engine?.cancelBackfill
      ? (id) => void commands.cancelBackfill(id).catch(() => {})
      : undefined,
    onLoadHistory: engine?.backfill
      ? (id) => void commands.backfill(id).catch(() => {})
      : undefined,
    onRenameFolder: rename
      ? (mailboxId, name) =>
          void rename
            .call(engine, { mailboxId, name })
            .catch(() => toast.error("Couldn't rename the folder."))
      : undefined,
    onDeleteFolder: remove
      ? (mailboxId) =>
          void remove
            .call(engine, { mailboxId })
            .catch(() => toast.error("Couldn't delete the folder."))
      : undefined,
  };
}

export function MailV4Frame({
  store,
  places,
  right,
  children,
}: {
  store: MailStore;
  places: MailLeftPanelProps;
  /** The right card's body; shown while Mail's panel is open. */
  right?: ReactNode;
  /** The list and the reader. */
  children: ReactNode;
}) {
  const panelOpen = useMailStore((s) => s.panel !== null, store);
  return (
    <FeaturePanelsShell
      feature="email"
      flushCenter
      rightOverlayBelow={MAIL_RIGHT_OVERLAY_BELOW}
      hideRight={!panelOpen || right == null}
      left={<MailLeftPanel {...places} />}
      center={<div className="flex h-full min-h-0 w-full min-w-0">{children}</div>}
      right={right}
    />
  );
}
