// Mail's ? sheet in Mail v4 (#keys-sheet, specs/mail-v4.md §14, AC63, AC68): "Mail's keys"
// with the preset's name, the frame's groups read through the person's keyboard preset
// and in this computer's words, and "Change in Settings → Keyboard". Its own chunk.

import { Settings } from "lucide-react";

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
  const groups = mailKeyGroups(preset, isMacPlatform());
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl" showCloseButton={false} data-mail-keys-sheet>
        <DialogHeader className="flex-row items-center justify-between gap-4">
          <DialogTitle>Mail's keys</DialogTitle>
          <DialogDescription className="text-xs">Preset: {keyPresetName(preset)}</DialogDescription>
        </DialogHeader>
        <MailKeyGrid groups={groups} />
        <DialogFooter className="sm:justify-between">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              onOpenChange(false);
              dispatchOpenSettings({ section: "keyboard" });
            }}
          >
            <Settings aria-hidden />
            Change in Settings → Keyboard
          </Button>
          <Button size="sm" onClick={() => onOpenChange(false)}>
            Close <Kbd>Esc</Kbd>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
