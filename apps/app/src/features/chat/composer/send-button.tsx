// The composer's Send (or Save) button. With Send later (CF-8, call 14; round 6
// frame 9 a2) it is a split button: Send and a "Send later" chevron, one fill.
// Split out of chat-composer.tsx (size ratchet).

import type { LexicalEditor } from "lexical";
import { SendHorizontal } from "lucide-react";
import { forwardRef, type RefObject, useMemo } from "react";

import { cn } from "@/lib/utils";

import { $exportStored } from "../markup-v2/lexical";
import { sendLaterBlocked, SendLaterMenu } from "../schedule/send-later-menu";
import { limitCopy, overLimit } from "./grammar";

/** The tool buttons' look (`+`, `@`, emoji, Send). */
export const TOOL_BUTTON_CLASS =
  "grid size-(--ctrl-h-sm) shrink-0 place-items-center rounded-md text-muted-foreground transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-active hover:text-foreground data-[state=open]:bg-state-active data-[state=open]:text-foreground";

export const ToolButton = forwardRef<
  HTMLButtonElement,
  {
    label: string;
    keys?: string;
    onClick?: () => void;
    children: React.ReactNode;
    className?: string;
  }
>(function ToolButton({ label, keys, onClick, children, className, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={keys ? `${label}  ${keys}` : label}
      onClick={onClick}
      // Keep the caret in the text (the emoji or chip goes where it was).
      onMouseDown={(e) => e.preventDefault()}
      className={cn(TOOL_BUTTON_CLASS, className)}
      {...rest}
    >
      {children}
    </button>
  );
});

export type SendLaterProps = {
  hasText: boolean;
  hasFiles: boolean;
  onPick: (at: Date) => void;
  onClosed: () => void;
};

export function SendButton({
  edit,
  canSend,
  onSend,
  later,
}: {
  edit: boolean;
  /** Lit when ⏎ would send: words, or files that go on their own (CV-9). */
  canSend: boolean;
  onSend: () => void;
  /** CF-8: the chevron (absent: a plain button). */
  later?: SendLaterProps | null;
}) {
  if (!later) {
    return (
      <ToolButton
        label={edit ? "Save" : "Send"}
        keys="⏎"
        onClick={onSend}
        data-ready={canSend ? "" : undefined}
        className={cn(
          "order-6",
          canSend &&
            "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground",
        )}
      >
        <SendHorizontal className="size-icon" aria-hidden />
      </ToolButton>
    );
  }
  return (
    <span
      data-slot="send-group"
      className={cn(
        "order-6 flex shrink-0 items-center rounded-md",
        canSend && "bg-primary text-primary-foreground",
      )}
    >
      <ToolButton
        label="Send"
        keys="⏎"
        onClick={onSend}
        data-ready={canSend ? "" : undefined}
        className={cn(
          "rounded-r-none",
          canSend &&
            "text-primary-foreground hover:bg-primary-foreground/15 hover:text-primary-foreground",
        )}
      >
        <SendHorizontal className="size-icon" aria-hidden />
      </ToolButton>
      <span
        aria-hidden
        className={cn("h-3.5 w-px shrink-0", canSend ? "bg-primary-foreground/25" : "bg-border")}
      />
      <SendLaterMenu
        ready={canSend}
        blocked={sendLaterBlocked({ hasText: later.hasText, hasFiles: later.hasFiles })}
        onPick={later.onPick}
        onClosed={later.onClosed}
      />
    </span>
  );
}

/**
 * Send later's step in the composer: the words only (it isn't offered with
 * files); the box empties once the server took it, unless you typed on
 * meanwhile. `fail` shows a refusal under the box (too long).
 */
export async function scheduleFromEditor(args: {
  editor: LexicalEditor | null;
  at: Date;
  onSendLater: (stored: string, at: string) => Promise<boolean>;
  fail: (message: string | null) => void;
  clear: (editor: LexicalEditor) => void;
}): Promise<void> {
  const { editor, at, onSendLater, fail, clear } = args;
  if (!editor) return;
  const stored = editor.getEditorState().read($exportStored);
  if (!stored.trim()) return;
  const over = overLimit(stored);
  if (over !== null) {
    fail(limitCopy(over));
    return;
  }
  fail(null);
  if (!(await onSendLater(stored, at.toISOString()))) return;
  if (editor.getEditorState().read($exportStored) !== stored) return;
  clear(editor);
}

/** The chevron's wiring for a composer (null: no Send later here). */
export function useSendLater(
  onSendLater: ((stored: string, at: string) => Promise<boolean>) | undefined,
  args: {
    editorRef: RefObject<LexicalEditor | null>;
    hasText: boolean;
    hasFiles: boolean;
    setError: (message: string | null) => void;
    clearAfterSend: (editor: LexicalEditor) => void;
  },
): SendLaterProps | null {
  const { editorRef, hasText, hasFiles, setError, clearAfterSend } = args;
  return useMemo(
    () =>
      onSendLater
        ? {
            hasText,
            hasFiles,
            onPick: (at: Date) =>
              void scheduleFromEditor({
                editor: editorRef.current,
                at,
                onSendLater,
                fail: setError,
                clear: clearAfterSend,
              }),
            onClosed: () => editorRef.current?.focus(),
          }
        : null,
    [onSendLater, hasText, hasFiles, editorRef, setError, clearAfterSend],
  );
}
