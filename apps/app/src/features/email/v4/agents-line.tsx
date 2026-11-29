// The agents line and Review (specs/mail-v4.md §13, `#agents`, 60 a, AC61). The line
// tops the inbox only while an agent did something since you last looked, with Review
// and Undo all as `#agents` draws them. Review isn't drawn for 60 a (A): it lists each
// action in the row shape of round 2a's request list (an icon, what was done, "Claude
// at 9:14", the conversation), each with its own Undo and Undo all in its head. The
// agent's name is plain text: no colour, badge or sparkle.

import { Check, Clock3, FileText, Link2, type LucideIcon, Pin, Tag, Zap } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import type { MailAgentAction } from "@/lib/runtime.types.mail-engine";

import { V4SystemLine } from "./mail-list-states";

export function V4AgentsLine(props: { text: string; onReview: () => void; onUndoAll: () => void }) {
  return (
    <div data-agents-line>
      <V4SystemLine
        icon={<Zap aria-hidden className="size-icon-sm shrink-0" />}
        action={
          <span className="flex shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              onClick={props.onReview}
            >
              Review
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              onClick={props.onUndoAll}
            >
              Undo all
            </Button>
          </span>
        }
      >
        {props.text}
      </V4SystemLine>
    </div>
  );
}

const ICONS: Record<MailAgentAction["kind"], LucideIcon> = {
  done: Check,
  snooze: Clock3,
  link: Link2,
  pin: Pin,
  label: Tag,
  draft: FileText,
};

/** An action's row in Review: what it did, who and when, the conversation, its Undo. */
export type V4AgentReviewRow = {
  action: MailAgentAction;
  label: string;
  meta: string;
  /** Undone, or kept because you'd moved the conversation since. */
  state: "undone" | "kept" | null;
};

function ReviewRow({ row, onUndo }: { row: V4AgentReviewRow; onUndo: () => void }) {
  const Icon = ICONS[row.action.kind];
  const sub = row.action.from ? `${row.action.from}: ${row.action.subject}` : row.action.subject;
  return (
    <li
      data-agent-action={row.action.id}
      className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-0.5 rounded-md px-2 py-2 hover:bg-state-hover"
    >
      <span className="row-span-2 flex size-7 items-center justify-center rounded-full bg-state-active text-muted-foreground">
        <Icon aria-hidden className="size-icon-sm" />
      </span>
      <span className="flex min-w-0 items-baseline gap-2">
        <span className="truncate font-medium text-foreground">{row.label}</span>
        <span className="shrink-0 text-xs text-subtle-foreground">{row.meta}</span>
      </span>
      <span className="row-span-2 flex justify-end">
        {row.state ? (
          <span className="px-2.5 text-xs text-muted-foreground">
            {row.state === "undone" ? "Undone" : "Your move stays"}
          </span>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            aria-label={`Undo ${row.label}: ${sub}`}
            onClick={onUndo}
          >
            Undo
          </Button>
        )}
      </span>
      <span className="min-w-0 truncate text-muted-foreground">{sub}</span>
    </li>
  );
}

export function V4AgentsReview(props: {
  title: string;
  rows: readonly V4AgentReviewRow[];
  onUndo: (id: string) => void;
  onUndoAll: () => void;
  onClose: () => void;
}) {
  const open = props.rows.filter((r) => r.state === null).length;
  return (
    <Dialog open onOpenChange={(o) => (o ? null : props.onClose())}>
      <DialogContent
        showCloseButton={false}
        className="max-w-xl gap-0 p-0"
        data-agents-review
        // The list's keys (e, j, s) stay on the list: nothing here triages by key.
        onKeyDown={(e) => {
          if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) e.stopPropagation();
        }}
      >
        <DialogHeader className="flex-row items-center gap-2 px-4 pt-3.5 pb-1.5">
          <DialogTitle className="flex-1 text-base">{props.title}</DialogTitle>
          <DialogDescription className="sr-only">
            Each thing the agent did, with its own Undo.
          </DialogDescription>
          <Button variant="secondary" size="sm" disabled={open === 0} onClick={props.onUndoAll}>
            Undo all
          </Button>
        </DialogHeader>
        <ul
          aria-label="What the agent did"
          className="flex max-h-96 flex-col overflow-y-auto px-2 pb-2 text-sm"
        >
          {props.rows.map((r) => (
            <ReviewRow key={r.action.id} row={r} onUndo={() => props.onUndo(r.action.id)} />
          ))}
        </ul>
        <div className="flex justify-end border-t border-border px-4 py-2.5">
          <Button variant="ghost" size="sm" className="gap-1.5" onClick={props.onClose}>
            Close
            <Kbd>Esc</Kbd>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
