// The quit question (specs/mail-v4.md §6, AC38, 55 a; #quit): quitting Moduo (⌘Q, or
// closing the last window on Windows) with an email due in the next 24 hours asks
// once: "Quit Moduo?", "1 email is scheduled for 9:00 tomorrow. It sends when you
// next open Moduo.", the due emails, then Quit and Keep open (↵, the default; Esc
// keeps it open too). The close hook that asks it is Rust's (Engine lane).

import { Clock3 } from "lucide-react";
import { useRef } from "react";

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";

import {
  quitItem,
  quitLine,
  quitListLabel,
  quitMeta,
  quitTo,
  type V4OutboxEntry,
} from "./outbox-model";

export function V4QuitDialog(props: {
  open: boolean;
  due: readonly V4OutboxEntry[];
  nowMs: number;
  onQuit: () => void;
  onKeepOpen: () => void;
}) {
  const keep = useRef<HTMLButtonElement>(null);
  return (
    <AlertDialog open={props.open} onOpenChange={(o) => (o ? null : props.onKeepOpen())}>
      <AlertDialogContent
        className="max-w-md"
        data-quit-dialog
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          keep.current?.focus();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Quit Moduo?</AlertDialogTitle>
          <AlertDialogDescription className="text-foreground">
            {quitLine(props.due, props.nowMs)}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ul aria-label={quitListLabel(props.due)} className="flex min-w-0 flex-col gap-1">
          {props.due.map((e) => (
            <li
              key={e.id}
              aria-label={quitItem(e)}
              className="flex min-w-0 items-center gap-2.5 rounded-md bg-muted px-2.5 py-2 text-sm text-foreground"
            >
              <Clock3 aria-hidden className="size-icon-sm shrink-0 text-muted-foreground" />
              {/* The subject gives way first, so who it goes to stays in view. */}
              <span aria-hidden className="flex min-w-0 flex-1">
                <span className="min-w-0 truncate">{e.subject || "(no subject)"}</span>
                <span className="shrink-0 whitespace-pre">{quitTo(e)}</span>
              </span>
              {e.atMs !== null ? (
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {quitMeta(e.atMs)}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        <AlertDialogFooter className="min-w-0">
          <Button variant="ghost" onClick={props.onQuit}>
            Quit
          </Button>
          <Button ref={keep} onClick={props.onKeepOpen} className="gap-1.5">
            Keep open
            <Kbd>↵</Kbd>
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
