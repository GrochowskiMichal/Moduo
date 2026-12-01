// Mail v4's undo-send toast (specs/mail-v4.md §4; #undo-send): "Sending to Ana Ruiz in
// 4 s" with a countdown bar and Undo ⌘Z, also after Send & next and from the popped-out
// window. The countdown runs to the engine's send time (the send handle's
// `sendAtMs`) through today's undo window (Settings → Mail, undo send).

import { useEffect, useState } from "react";

import { Progress } from "@/components/ui/progress";
import { UNDO_TOAST_MS, undoToast } from "@/lib/undo-toast";

import { KEYED_TOAST } from "../ui/mail-toast";

/** "Ana Ruiz", "Ana Ruiz and Tomasz Nowak", "Ana Ruiz and 2 others". */
export function v4SendTo(
  to: string,
  nameFor: (email: string) => string | null = () => null,
): string {
  const names = to
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const m = /^"?([^"<]*?)"?\s*<([^>]+)>$/.exec(part);
      const email = (m ? m[2]! : part).trim();
      return (m?.[1]?.trim() || nameFor(email.toLowerCase()) || email).trim();
    });
  if (names.length === 0) return "them";
  if (names.length === 1) return names[0]!;
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]} and ${names.length - 1} others`;
}

export function v4UndoSendText(to: string, seconds: number): string {
  return `Sending to ${to} in ${Math.max(0, seconds)} s`;
}

function Countdown(props: { to: string; untilMs: number; totalMs: number; now: () => number }) {
  const [left, setLeft] = useState(() => Math.max(0, props.untilMs - props.now()));
  const { untilMs, now } = props;
  useEffect(() => {
    const t = setInterval(() => setLeft(Math.max(0, untilMs - now())), 250);
    return () => clearInterval(t);
  }, [untilMs, now]);
  return (
    <span className="flex items-center gap-3 whitespace-nowrap">
      <span>{v4UndoSendText(props.to, Math.ceil(left / 1000))}</span>
      <Progress
        value={left}
        max={props.totalMs}
        size="sm"
        label="Time left to undo"
        className="w-12"
      />
    </span>
  );
}

/** Shows the toast; it closes when the engine sends. Returns the toast id. */
export function showV4UndoSendToast(opts: {
  to: string;
  untilMs: number;
  now: () => number;
  undoKey: string;
  onUndo: () => void;
}): string | number {
  const totalMs = Math.max(1, opts.untilMs - opts.now());
  return undoToast(
    <Countdown to={opts.to} untilMs={opts.untilMs} totalMs={totalMs} now={opts.now} />,
    {
      durationMs: totalMs,
      className: KEYED_TOAST,
      onUndo: opts.onUndo,
      undoKey: opts.undoKey,
    },
  );
}

/** Offline the send waits in the Outbox, so there's no countdown (W16). */
export const V4_OFFLINE_SEND_TEXT = "In Outbox. Sends when you're back online.";

/** The offline send's toast: where it went, with Undo (the engine takes a waiting send
 *  back while it waits). Returns the toast id and until when the undo key answers it. */
export function showV4OfflineSendToast(opts: {
  now: () => number;
  undoKey: string;
  onUndo: () => void;
}): { id: string | number; untilMs: number } {
  const id = undoToast(V4_OFFLINE_SEND_TEXT, {
    className: KEYED_TOAST,
    onUndo: opts.onUndo,
    undoKey: opts.undoKey,
  });
  return { id, untilMs: opts.now() + UNDO_TOAST_MS };
}
