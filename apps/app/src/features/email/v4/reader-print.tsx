// Print / Save as PDF for the open email (W14): the conversation as a print layout in
// the app's print root (components/app/print-root.tsx), so the paper holds the subject
// and every message, never the app around it. Each message: who, to whom, when, the
// body and the attachments' names. An HTML body prints in its own sandboxed frame (no
// scripts at all) at the height it measured on screen; one that never opened on screen
// can't measure itself (the print root isn't laid out until paper), so its text prints.

import { useEffect, useRef } from "react";

import type { MailMessage, MailThread } from "@/lib/runtime.types.mail-engine";
import { formatFullDate, formatTime } from "@/lib/time-format";

import { bodyIsPending } from "../reader/body-pending";
import { measuredFrameHeight } from "../reader/message-card";
import { buildReaderDoc, type ReaderImagesInput } from "../reader/sanitize";
import { toLineV4 } from "./reader-model";

/** How long printing waits for the frames to load before it goes anyway. */
const FRAMES_WAIT_MS = 1_500;

const senderName = (m: MailMessage) => m.from.name.trim() || m.from.email;

/** The text of a sanitized document (scripts and styles left out). */
function textOf(srcDoc: string): string {
  const doc = new DOMParser().parseFromString(srcDoc, "text/html");
  doc.querySelectorAll("script, style").forEach((n) => {
    n.remove();
  });
  return (doc.body.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim();
}

type Printed =
  | { kind: "frame"; srcDoc: string; height: number }
  | { kind: "text"; text: string }
  | { kind: "none" };

function printedBody(m: MailMessage, images: ReaderImagesInput, trackerBlocking: boolean): Printed {
  if (bodyIsPending(m)) return m.snippet ? { kind: "text", text: m.snippet } : { kind: "none" };
  if (!m.html) return { kind: "text", text: m.text ?? m.snippet };
  const doc = buildReaderDoc(m.id, m.html, images, trackerBlocking, false);
  const height = measuredFrameHeight(m.id);
  if (height) return { kind: "frame", srcDoc: doc.srcDoc, height };
  return { kind: "text", text: m.text?.trim() || textOf(doc.srcDoc) };
}

function once(done: { current: boolean }, ready: { current: () => void }) {
  if (done.current) return;
  done.current = true;
  ready.current();
}

export function V4PrintLayout({
  thread,
  self,
  images,
  trackerBlocking,
  onReady,
}: {
  thread: MailThread;
  self: ReadonlySet<string>;
  images: (m: MailMessage) => ReaderImagesInput;
  trackerBlocking: boolean;
  /** Every frame has loaded (or the wait ran out): the page can print. */
  onReady: () => void;
}) {
  const bodies = thread.messages.map((m) => printedBody(m, images(m), trackerBlocking));
  const frames = bodies.filter((b) => b.kind === "frame").length;
  const loaded = useRef(0);
  const ready = useRef(onReady);
  ready.current = onReady;
  const done = useRef(false);
  useEffect(() => {
    const go = () => once(done, ready);
    if (frames === 0) return go();
    const wait = window.setTimeout(go, FRAMES_WAIT_MS);
    return () => window.clearTimeout(wait);
  }, [frames]);
  const onFrame = () => {
    loaded.current += 1;
    if (loaded.current >= frames) once(done, ready);
  };

  return (
    <article className="flex flex-col gap-4 p-2" data-print-email={thread.row.threadId}>
      <h1 className="text-xl font-semibold text-foreground">
        {thread.row.subject || "(no subject)"}
      </h1>
      {thread.messages.map((m, i) => {
        const body = bodies[i]!;
        const files = m.attachments.filter((a) => !a.isInline).map((a) => a.filename);
        return (
          <section
            key={m.id}
            aria-label={`Message from ${senderName(m)}`}
            className="flex flex-col gap-2 border-t border-hairline pt-3"
          >
            <header className="flex flex-col text-xs text-muted-foreground">
              <span className="text-sm font-semibold text-foreground">
                {senderName(m)}
                {m.from.name.trim() ? (
                  <span className="ml-1.5 font-normal text-muted-foreground">{m.from.email}</span>
                ) : null}
              </span>
              <span>{toLineV4(m, self)}</span>
              <span>{`${formatFullDate(m.dateMs)}, ${formatTime(m.dateMs)}`}</span>
            </header>
            {body.kind === "frame" ? (
              // Foreign HTML, sandboxed with nothing allowed; its height is runtime
              // geometry measured on screen, so the inline style is fine.
              <iframe
                title={`Message from ${senderName(m)}`}
                sandbox=""
                srcDoc={body.srcDoc}
                onLoad={onFrame}
                className="block w-full"
                style={{ height: body.height }}
              />
            ) : body.kind === "text" ? (
              <p className="text-sm whitespace-pre-wrap text-foreground">{body.text}</p>
            ) : null}
            {files.length > 0 ? (
              <p className="text-xs text-muted-foreground">{`Attachments: ${files.join(", ")}`}</p>
            ) : null}
          </section>
        );
      })}
    </article>
  );
}
