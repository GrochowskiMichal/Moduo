// Mail's ? sheet in Mail v4 (#keys-sheet, specs/mail-v4.md §14, AC63, AC68): "Mail's keys"
// with the preset's name, the frame's groups read through the person's keyboard preset
// and in this computer's words, and "Change in Settings → Keyboard". Its own chunk.

import { Settings } from "lucide-react";
import { useRef } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { keyPresetName } from "@/lib/hotkeys/presets";
import { isMacPlatform } from "@/lib/hotkeys/use-app-hotkeys";
import { usePreferencesValue } from "@/lib/preferences";
import { cn } from "@/lib/utils";

import { dispatchOpenSettings } from "../../settings/settings-events";
import { MailKeyGrid } from "./keys-grid";
import { mailKeyGroups } from "./keys-sheet-model";

export function MailKeysSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const preset = usePreferencesValue().keyPreset;
  const mac = isMacPlatform();
  const groups = mailKeyGroups(preset, mac);
  // Close takes the focus, as the frame's primary button (the link stays quiet).
  const close = useRef<HTMLButtonElement>(null);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        // Windows' words (Ctrl+Shift+D) need the wider sheet.
        className={cn(
          "max-h-[calc(100vh-4rem)] grid-rows-[auto_minmax(0,1fr)_auto]",
          mac ? "max-w-3xl" : "max-w-4xl",
        )}
        showCloseButton={false}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          close.current?.focus();
        }}
        data-mail-keys-sheet
      >
        <DialogHeader className="flex-row items-center justify-between gap-4">
          <DialogTitle>Mail's keys</DialogTitle>
          <DialogDescription className="text-xs">Preset: {keyPresetName(preset)}</DialogDescription>
        </DialogHeader>
        <div className="pane-scroll h-full min-h-0 overflow-y-auto">
          <MailKeyGrid groups={groups} />
        </div>
        <DialogFooter className="sm:justify-between">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onOpenChange(false);
              dispatchOpenSettings({ section: "keyboard" });
            }}
          >
            <Settings aria-hidden />
            Change in Settings → Keyboard
          </Button>
          <Button ref={close} size="sm" onClick={() => onOpenChange(false)}>
            Close <Kbd>Esc</Kbd>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
