// The frame Mail v4's sheets share (MV4-10; #assign, #chat): a dialog in the page with
// its title, a body of fields, and Cancel beside the primary action with ⌘↵. A failed
// action keeps everything typed and says so in a banner with Retry (2a:sheets-postfail).

import { AlertTriangle } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { isMacPlatform } from "@/lib/hotkeys/use-app-hotkeys";

import { keyText } from "./keys-platform";
import { V4ComposerBanner } from "./send-failed-banner";

export function V4Sheet(props: {
  title: string;
  /** For assistive tech: what the sheet does. */
  description: string;
  action: string;
  canSubmit: boolean;
  busy: boolean;
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
  data: string;
}) {
  const mac = isMacPlatform();
  const submit = () => {
    if (props.canSubmit && !props.busy) props.onSubmit();
  };
  return (
    <Dialog open onOpenChange={(o) => (o ? null : props.onClose())}>
      <DialogContent
        showCloseButton={false}
        className="gap-0 p-0"
        data-mail-sheet={props.data}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            submit();
          }
        }}
      >
        <DialogHeader className="px-4 pt-3.5 pb-1.5">
          <DialogTitle className="text-base">{props.title}</DialogTitle>
          <DialogDescription className="sr-only">{props.description}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 px-4 pt-1.5 pb-3.5 text-sm">{props.children}</div>
        <div className="flex justify-end gap-2 border-t border-border px-4 py-2.5">
          <Button variant="ghost" size="sm" onClick={props.onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            className="gap-1.5"
            disabled={!props.canSubmit || props.busy}
            onClick={submit}
          >
            {props.action}
            <Kbd className="border-primary-foreground/25 bg-transparent text-primary-foreground/80">
              {keyText("⌘↵", mac)}
            </Kbd>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The excerpt you picked, quoted; or how to pick one. */
export function V4Excerpt({ text }: { text: string }) {
  return text ? (
    <blockquote
      data-sheet-excerpt
      className="border-l-2 border-hairline py-1 pl-3 text-sm text-muted-foreground"
    >
      “{text}”
    </blockquote>
  ) : (
    <p data-sheet-no-excerpt className="text-xs text-subtle-foreground">
      No excerpt yet. Select text in the email to add one.
    </p>
  );
}

/** "Couldn't post to #kestrel. Your message is kept." with Retry (none for a refusal
 *  that trying again won't change). */
export function V4SheetFailed({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <V4ComposerBanner
      tone="warn"
      role="alert"
      icon={<AlertTriangle aria-hidden className="size-icon-sm shrink-0" />}
      actions={
        onRetry ? (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Retry
          </Button>
        ) : null
      }
    >
      {text}
    </V4ComposerBanner>
  );
}
