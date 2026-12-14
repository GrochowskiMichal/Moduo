// A conversation row's hover actions (call 12, prototype round 6 frame 8 "a"):
// Mark read, Mute (Unmute on a muted one) and Leave, or Close for a direct
// message. They sit over the row's right end on hover or keyboard focus, so
// the label never re-truncates under the cursor (DESIGN_RULES R6), and never
// on the conversation that's open.

import { Bell, BellOff, Check, LogOut, X } from "lucide-react";
import type * as React from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import type { ChatRow } from "./sidebar-model";

export type SidebarRowHandlers = {
  onMarkRead: (channelId: string) => void;
  /** Mute is "Nothing"; Unmute goes back to the conversation's default level. */
  onMute: (channelId: string, muted: boolean) => void;
  onLeave: (channelId: string) => void;
  /** A direct message: out of the panel until something new lands. */
  onClose: (channelId: string) => void;
};

export function SidebarRowActions({
  row,
  handlers,
  closable = true,
}: {
  row: ChatRow;
  handlers: SidebarRowHandlers;
  /** A direct message may be closed (not from Pinned, where it stays). */
  closable?: boolean;
}) {
  const id = row.channel.id;
  const dm = row.channel.kind === "dm";
  // General can't be left; the D.I. channel neither (ANW-7 keeps everyone in it).
  const canLeave = !dm && !row.channel.isDefault && !row.channel.anwRoom;
  return (
    <span
      data-slot="sidebar-row-actions"
      className={cn(
        // The panel's fill under the row's hover fill: the label's end hides under it.
        "pointer-events-none absolute inset-y-0 right-0 flex items-center rounded-r-md bg-card opacity-0",
        "transition-opacity duration-(--motion-fade) ease-(--ease-out)",
        "group-hover/row:pointer-events-auto group-hover/row:opacity-100",
        "focus-within:pointer-events-auto focus-within:opacity-100",
      )}
    >
      <span className="flex h-full items-center gap-px rounded-r-md bg-state-hover pr-1.5 pl-1">
        <RowAction
          label="Mark read"
          icon={<Check />}
          disabled={!row.unread}
          onClick={() => handlers.onMarkRead(id)}
        />
        <RowAction
          label={row.muted ? "Unmute" : "Mute"}
          icon={row.muted ? <Bell /> : <BellOff />}
          onClick={() => handlers.onMute(id, !row.muted)}
        />
        {dm ? (
          closable ? (
            <RowAction label="Close" icon={<X />} onClick={() => handlers.onClose(id)} />
          ) : null
        ) : canLeave ? (
          <RowAction label="Leave" icon={<LogOut />} onClick={() => handlers.onLeave(id)} />
        ) : null}
      </span>
    </span>
  );
}

function RowAction({
  label,
  icon,
  disabled = false,
  onClick,
}: {
  label: string;
  icon: React.ReactNode;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-disabled={disabled || undefined}
          data-row-action={label}
          onClick={() => {
            if (!disabled) onClick();
          }}
          className={cn(
            "flex size-5 items-center justify-center rounded-sm text-muted-foreground outline-none",
            "transition-colors duration-(--motion-fade) ease-(--ease-out)",
            "hover:bg-state-active hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            "aria-disabled:opacity-50 aria-disabled:hover:bg-transparent [&_svg]:size-icon-sm",
          )}
        >
          {icon}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
