// Settings → Preferences → Top bar (AO-9, call 29a): the module tabs this
// person shows, one switch each. Home always shows. The top bar's tab menu
// ("Edit tabs") opens here.

import { visibleModuleNavItems } from "../../../components/app/app-chrome-constants";
import { hideableModuleOf, TOP_BAR_SETTINGS_SUB } from "../../../components/app/module-tabs";
import { Switch } from "../../../components/ui/switch";
import { updatePreferences, usePreferencesValue } from "../../../lib/preferences";
import { useWorkspace } from "../../../providers/workspace-provider";
import { PrefGroup, PrefRow } from "./preferences-section";

export function TopBarGroup() {
  const { modulePermissions } = useWorkspace();
  const { hiddenModules } = usePreferencesValue();
  const items = visibleModuleNavItems(modulePermissions);

  return (
    <div data-settings-sub={TOP_BAR_SETTINGS_SUB}>
      <PrefGroup
        label="Top bar"
        description="A hidden module stays in search, links and capture, with its key."
      >
        {items.map((item) => {
          const id = hideableModuleOf(item);
          if (!id) {
            return (
              <PrefRow key={item.href} title={item.label} description="Home always shows.">
                <Switch checked disabled aria-label={`Show ${item.label} in the top bar`} />
              </PrefRow>
            );
          }
          const shown = !hiddenModules.includes(id);
          return (
            <PrefRow key={item.href} title={item.label}>
              <Switch
                checked={shown}
                aria-label={`Show ${item.label} in the top bar`}
                onCheckedChange={(next) =>
                  updatePreferences({
                    hiddenModules: next
                      ? hiddenModules.filter((m) => m !== id)
                      : [...hiddenModules, id],
                  })
                }
              />
            </PrefRow>
          );
        })}
      </PrefGroup>
    </div>
  );
}
