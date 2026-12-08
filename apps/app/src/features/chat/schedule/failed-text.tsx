// A scheduled message that couldn't go, in a conversation you can no longer
// open (CF-8 review): Catch up's "Couldn't send your scheduled message to Q"
// line shows its saved words, one line, expandable, with Copy. The row is
// yours (the table's policy reads your own rows whatever the conversation),
// so the words are never out of reach.

import { Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { parseStored, toBodyText } from "../markup-v2";
import type { ChatRuntime, ChatScheduledMessage } from "../model";

/** The plain words of a scheduled message (its stored form, as a message's). */
export function scheduledText(row: Pick<ChatScheduledMessage, "body">): string {
  return toBodyText(parseStored(row.body));
}

export function FailedScheduledText({
  chat,
  channelId,
}: {
  chat: Pick<ChatRuntime, "scheduled"> | null;
  channelId: string;
}) {
  const [rows, setRows] = useState<ChatScheduledMessage[] | null>(null);
  useEffect(() => {
    if (!chat) return;
    let live = true;
    void chat.scheduled(channelId).then((res) => {
      if (live) setRows((res.data ?? []).filter((r) => r.failedAt));
    });
    return () => {
      live = false;
    };
  }, [chat, channelId]);
  if (!rows || rows.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2 px-2" data-slot="failed-scheduled">
      {rows.map((row) => (
        <FailedRow key={row.id} text={scheduledText(row)} />
      ))}
    </ul>
  );
}

function FailedRow({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="flex min-w-0 items-start gap-2 rounded-md border border-hairline px-2 py-1.5">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "min-w-0 flex-1 rounded-sm text-left text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring",
          open ? "whitespace-pre-wrap" : "truncate",
        )}
      >
        {text}
      </button>
      <Button
        size="sm"
        variant="ghost"
        aria-label="Copy the message"
        onClick={() =>
          void navigator.clipboard
            ?.writeText(text)
            .then(() => toast("Text copied"))
            .catch(() => toast("Couldn't copy the text."))
        }
      >
        <Copy aria-hidden />
        Copy
      </Button>
    </li>
  );
}
