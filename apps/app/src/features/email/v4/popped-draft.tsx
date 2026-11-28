// The popped-out draft (specs/mail-v4.md §5, 24 a; #popped, #windows-draft,
// 2a:composer-poppedfail): ⌘⇧D moves the draft into its own small window titled
// "Draft: Re: {subject}" so you keep triaging; "Put back ⌘⇧D" returns it to its
// conversation and closing keeps it in Drafts. On the desktop it is its own OS
// window (a second Tauri window, the engine/desktop lane); here it is an in-page
// stand-in. `V4PoppedDraftContent` is what that window mounts.

import { X } from "lucide-react";
import type { ReactNode } from "react";

import { isMacPlatform } from "@/lib/hotkeys/use-app-hotkeys";
import { cn } from "@/lib/utils";

/** "Draft: Re: Spring campaign: hero photos". */
export function poppedTitle(subject: string): string {
  return `Draft: ${subject.trim() || "New email"}`;
}

/** The window's own content (title bar aside): what a desktop window mounts. */
export function V4PoppedDraftContent({ children }: { children: ReactNode }) {
  return <div className="flex min-h-0 flex-col">{children}</div>;
}

/** The in-page stand-in: a small floating window beside the right card. */
export function V4PoppedDraftWindow(props: {
  subject: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const mac = isMacPlatform();
  const title = poppedTitle(props.subject);
  return (
    <div
      role="dialog"
      aria-label="Draft window"
      data-popped-draft
      className="absolute right-88 bottom-4 z-20 flex w-120 max-w-full flex-col overflow-hidden rounded-lg border border-border bg-card shadow-lg"
    >
      <div
        className={cn(
          "flex items-center gap-1.5 border-b border-border px-2.5 py-1.5 text-xs text-muted-foreground",
        )}
      >
        {mac ? (
          <span className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Close (keeps the draft in Drafts)"
              className="size-2.5 rounded-full bg-hairline outline-none hover:bg-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
              onClick={props.onClose}
            />
            <span aria-hidden className="size-2.5 rounded-full bg-hairline" />
            <span aria-hidden className="size-2.5 rounded-full bg-hairline" />
          </span>
        ) : null}
        <span className={cn("min-w-0 flex-1 truncate", mac && "text-center")}>{title}</span>
        {mac ? (
          <span aria-hidden className="w-10" />
        ) : (
          <button
            type="button"
            aria-label="Close (keeps the draft in Drafts)"
            className="rounded-sm p-0.5 outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-ring"
            onClick={props.onClose}
          >
            <X aria-hidden className="size-icon-sm" />
          </button>
        )}
      </div>
      <V4PoppedDraftContent>{props.children}</V4PoppedDraftContent>
    </div>
  );
}
