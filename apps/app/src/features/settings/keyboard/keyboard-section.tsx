// Settings → Keyboard (#settings-keys, specs/mail-v4.md §14, AC63): the keyboard preset
// (Moduo, Superhuman / Gmail, Spark, Apple Mail) for every module's keys, and Mail's keys
// as the chosen preset has them. The choice is a per-person preference
// (`user_preferences.preferences.keyPreset`, synced like the rest of Preferences); main.tsx
// turns it on with Mail v4's flag. Only reachable with the flag on (settings-modal.tsx).

import { SegmentedControl } from "@/components/ui/segmented-control";
import { MailKeyGrid } from "@/features/email/v4/keys-grid";
import { mailKeyGroups } from "@/features/email/v4/keys-sheet-model";
import { KEY_PRESETS, keyPresetId } from "@/lib/hotkeys/presets";
import { isMacPlatform } from "@/lib/hotkeys/use-app-hotkeys";
import { updatePreferences, usePreferencesValue } from "@/lib/preferences";

import { PrefGroup } from "../sections/preferences-section";
import { SettingsSectionShell } from "../sections/section-shell";

const PRESET_ITEMS = KEY_PRESETS.map((p) => ({ value: p.id, label: p.name }));

export function KeyboardSection() {
  const preset = keyPresetId(usePreferencesValue().keyPreset);
  return (
    <SettingsSectionShell title="Keyboard">
      <PrefGroup label="Preset" description="Applies to every module's keys.">
        <div className="py-3">
          <SegmentedControl
            size="sm"
            aria-label="Preset"
            value={preset}
            items={PRESET_ITEMS}
            onValueChange={(keyPreset) => updatePreferences({ keyPreset })}
          />
        </div>
      </PrefGroup>
      <PrefGroup label="Mail">
        <div className="py-4">
          <MailKeyGrid groups={mailKeyGroups(preset, isMacPlatform())} />
        </div>
      </PrefGroup>
      <p className="px-1 text-xs text-muted-foreground">
        Changing single keys comes later, for the whole app.
      </p>
    </SettingsSectionShell>
  );
}
