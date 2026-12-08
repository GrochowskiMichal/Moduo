// Your scheduled messages at the end of the conversation (CF-8, call 14;
// round 6 frame 9): drawn as yours, grey, with when they go ("Sends tomorrow
// 9:00 AM"). Only you see them. Their ⋯ offers Send now, Edit and Cancel.
// One the server couldn't send says why and keeps its text: Edit puts it back
// in the composer as a draft, Send now tries again, Cancel drops it.

import { AlertCircle, Clock, MoreHorizontal } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { PersonAvatar } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";
import { useTimeRegion } from "@/lib/time-region";

import type { ChatPerson, ChatScheduledMessage } from "../model";
import { type BodyContext, MessageBody } from "../stream/message-body";
import { scheduledLabel } from "./send-later-times";

/** A minute's tick: "Sends today 17:30" reads right after midnight too. */
function useMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function ScheduledRows({
  rows,
  self,
  selfName,
  ctx,
  editingId,
  renderEditor,
  onSendNow,
  onEdit,
  onCancel,
}: {
  rows: readonly ChatScheduledMessage[];
  self: ChatPerson | undefined;
  selfName: string;
  ctx: BodyContext;
  /** The row being edited in place (a waiting one). */
  editingId: string | null;
  renderEditor: (row: ChatScheduledMessage) => ReactNode;
  onSendNow: (row: ChatScheduledMessage) => void;
  /** A waiting row edits in place; a failed one goes back to the composer. */
  onEdit: (row: ChatScheduledMessage) => void;
  onCancel: (row: ChatScheduledMessage) => void;
}) {
  const region = useTimeRegion();
  const now = useMinute();
  if (rows.length === 0) return null;
  return (
    <section aria-label="Scheduled messages" data-slot="scheduled-messages" className="pb-1">
      {rows.map((row, i) => {
        const failed = !!row.failedAt;
        const editing = editingId === row.id && !failed;
        return (
          <div
            key={row.id}
            // Only the first of a run shows its person, as a stream's group does.
            className={i === 0 ? "pt-(--feed-person-gap)" : undefined}
          >
            <div
              // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- the stream's rows are articles too
              role="article"
              aria-label={`Scheduled message, ${failed ? "couldn't send" : scheduledLabel(new Date(row.sendAt), now, region.timeZone, region.hour12)}`}
              data-scheduled-id={row.id}
              data-failed={failed ? "" : undefined}
              data-editing={editing ? "" : undefined}
              className="group/sched relative grid grid-cols-[var(--avatar-feed)_minmax(0,1fr)] gap-x-(--pad-x-sm) rounded-md px-(--pad-x-sm) py-0.75 transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-hover data-[editing]:bg-feed-editing data-[editing]:hover:bg-feed-editing"
            >
              {i === 0 ? (
                <PersonAvatar
                  name={selfName}
                  id={row.authorId}
                  src={self?.avatarUrl}
                  size="feed"
                  className="mt-0.5 opacity-60"
                />
              ) : (
                <span aria-hidden />
              )}
              <div className="min-w-0">
                {i === 0 ? (
                  <div className="text-md leading-normal font-semibold text-muted-foreground">
                    {selfName}
                  </div>
                ) : null}
                {editing ? (
                  renderEditor(row)
                ) : (
                  <MessageBody
                    message={{
                      id: row.id,
                      updatedAt: row.updatedAt,
                      body: row.body,
                      editedAt: null,
                    }}
                    ctx={ctx}
                    className="text-muted-foreground"
                  />
                )}
                <div
                  data-slot="scheduled-label"
                  className={
                    failed
                      ? "mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-destructive"
                      : "mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"
                  }
                >
                  {failed ? (
                    <AlertCircle aria-hidden className="size-icon-xs shrink-0" />
                  ) : (
                    <Clock aria-hidden className="size-icon-xs shrink-0" />
                  )}
                  <span className="min-w-0 truncate">
                    {failed
                      ? `Couldn't send. ${row.failedReason ?? ""}`.trim()
                      : scheduledLabel(new Date(row.sendAt), now, region.timeZone, region.hour12)}
                  </span>
                  {editing ? null : (
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <IconButton
                          icon={MoreHorizontal}
                          label="Scheduled message options"
                          tooltip={null}
                          size="sm"
                          className="opacity-0 group-hover/sched:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
                        />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-48">
                        <DropdownMenuItem onSelect={() => onSendNow(row)}>
                          Send now
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => onEdit(row)}>Edit</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => onCancel(row)}>Cancel</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </section>
  );
}
