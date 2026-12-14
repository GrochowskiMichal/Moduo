// Mail v4's "Remind me if no reply" while writing (call 157 b, today's Mail had it): the
// composer's ⋯ holds it (⌘⇧H), it asks when with w's picker (the same presets and
// words), and a quiet note in the Send row says it's set ("Remind me Fri if no reply",
// with × to take it off). Replies only: a new email or a forward has no conversation to
// set it on until it is sent. The session sets it on the conversation as the email goes
// (Send, Send & Done, Send later) through the engine's `setFollowUp`, so a reply clears it
// exactly as it clears w's.

import { MoreHorizontal, X } from "lucide-react";
import { useState } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";

import type { ComposeSession, ComposeState } from "../compose/session";
import { shortDay } from "../reader/reader-format";
import { EmailSnoozePicker, type PickerAnchor } from "../ui/email-snooze-picker";
import { keyText } from "./keys-platform";

export type ComposerRemind = ReturnType<typeof useComposerRemind>;

/** The reminder's state: whether it can be set here, and its picker. */
export function useComposerRemind(session: ComposeSession, state: ComposeState) {
  const [anchor, setAnchor] = useState<PickerAnchor | null>(null);
  const [open, setOpen] = useState(false);
  const [trigger, setTrigger] = useState<HTMLSpanElement | null>(null);
  const on = session.canFollowUp && !!state.threadId;
  return {
    on,
    open,
    anchor,
    setTrigger,
    setOpen,
    /** The menu's item and ⌘⇧H: the picker on the ⋯ button. */
    ask: () => {
      if (!on) return;
      setAnchor(trigger);
      setOpen(true);
    },
    pick: (at: Date) => void session.update({ followUp: at.getTime() }),
    clear: () => void session.update({ followUp: null }),
  };
}

/** The composer's ⋯ (only where a reminder can be set) and the picker it opens. */
export function ComposerRemindMenu({ remind, now }: { remind: ComposerRemind; now: () => number }) {
  if (!remind.on) return null;
  return (
    <>
      <DropdownMenu>
        <span ref={remind.setTrigger} className="inline-flex">
          <DropdownMenuTrigger asChild>
            <IconButton
              label="More"
              icon={MoreHorizontal}
              tooltip={null}
              className="data-[state=open]:bg-state-active"
            />
          </DropdownMenuTrigger>
        </span>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuItem onSelect={remind.ask}>
            Remind me if no reply…
            <DropdownMenuShortcut>{keyText("⌘⇧H")}</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <EmailSnoozePicker
        mode="remind"
        open={remind.open}
        anchor={remind.anchor}
        now={now}
        onOpenChange={remind.setOpen}
        onPick={remind.pick}
      />
    </>
  );
}

/** "Remind me Fri if no reply" and its ×, once a reminder is set. */
export function ComposerRemindNote({
  remind,
  state,
  now,
}: {
  remind: ComposerRemind;
  state: ComposeState;
  now: () => number;
}) {
  if (!remind.on || !state.followUp) return null;
  return (
    <span
      data-composer-remind
      className="flex min-w-0 items-center gap-0.5 text-xs text-muted-foreground"
    >
      <span className="truncate">{`Remind me ${shortDay(state.followUp, now())} if no reply`}</span>
      <IconButton label="Don't remind me" icon={X} tooltip={null} onClick={remind.clear} />
    </span>
  );
}
