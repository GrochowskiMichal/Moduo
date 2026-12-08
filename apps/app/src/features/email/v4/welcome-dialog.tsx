// Mail's welcome screen (call 152 a): "Mail", the three keys that make it fast, and one
// button. Esc, a click outside and "Got it" all close it, and closing records it as seen
// (welcome.tsx). Keys read in this computer's words (keys-platform.ts: "Shift S" on
// Windows) and follow the keyboard preset, as Mail's other screens do.

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";

import { keyText } from "./keys-platform";

const LINES: readonly [key: string, text: string][] = [
  ["e", "marks an email Done"],
  ["⇧S", "sets it aside for later"],
  ["?", "shows every key"],
];

export function MailWelcomeDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        data-slot="mail-welcome"
        className="max-w-sm"
        showCloseButton={false}
        aria-describedby={undefined}
      >
        <DialogHeader>
          <DialogTitle>Mail</DialogTitle>
        </DialogHeader>
        <ul className="flex flex-col gap-2 text-sm text-foreground">
          {LINES.map(([key, text]) => (
            <li key={key}>
              <Kbd>{keyText(key)}</Kbd> {text}
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button onClick={onClose}>Got it</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
