import type { ReactNode } from "react";

import { Eyebrow } from "../../../components/ui/eyebrow";
import { legacyShade, useAppearance } from "../../../lib/appearance";
import { LEGACY_SHADE_TINT } from "../../../lib/theme-model";
import { AccentPicker } from "../appearance/accent-picker";
import { DensityPicker } from "../appearance/density-picker";
import { FontPicker } from "../appearance/font-picker";
import { RadiusPicker } from "../appearance/radius-picker";
import { ShadePicker } from "../appearance/shade-picker";
import { TabsPicker } from "../appearance/tabs-picker";
import { ThemePicker } from "../appearance/theme-picker";
import { SettingsSectionShell } from "./section-shell";

/** A labelled cluster of pickers (Color / Type / Layout). The eyebrow sits
 *  above the card so each picker row keeps its `first:pt-0` divider rhythm. */
function AppearanceGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <Eyebrow className="px-1">{label}</Eyebrow>
      <section className="flex flex-col rounded-lg border border-border bg-card px-6 pb-6 pt-5">
        {children}
      </section>
    </div>
  );
}

// One typeface drives the whole app (font picker below); hierarchy is weight/
// size, not a display/body split. There is no text-size setting — density is
// the size axis. Synced across devices: surface, Match system, tint, accent,
// contrast, radius, font. Per-device (localStorage): density + module navigation.
//
// TH-4 moved the state to surface + tint; until TH-5 rebuilds these rows, the
// old Theme and Shade pickers drive it: Dark keeps a chosen Black, a shade
// picks the tint it now renders as.
export function AppearanceSection() {
  const {
    appearance,
    effective,
    setAppearance,
    setAccent,
    setDensity,
    setRadius,
    setFont,
    setTabs,
  } = useAppearance();

  const setTheme = (theme: "dark" | "light") =>
    setAppearance({
      surface: theme === "light" ? "light" : appearance.surface === "black" ? "black" : "dark",
      matchSystem: false,
    });

  return (
    <SettingsSectionShell
      title="Appearance"
      description="Theme, type, and layout. Changes preview live against the app behind this modal."
    >
      <p className="text-xs text-muted-foreground">
        Most appearance settings follow you across your devices. Density and module navigation are
        set per device.
      </p>

      <AppearanceGroup label="Color">
        <ThemePicker value={effective.theme} onChange={setTheme} />
        <ShadePicker
          value={legacyShade(appearance)}
          onChange={(shade) => setAppearance({ tint: LEGACY_SHADE_TINT[shade] })}
        />
        <AccentPicker value={appearance.accent} onChange={setAccent} />
      </AppearanceGroup>

      <AppearanceGroup label="Type">
        <FontPicker value={appearance.font} onChange={setFont} />
      </AppearanceGroup>

      <AppearanceGroup label="Layout">
        <DensityPicker value={appearance.density} onChange={setDensity} />
        <RadiusPicker value={appearance.radius} onChange={setRadius} />
        <TabsPicker value={appearance.tabs} onChange={setTabs} />
      </AppearanceGroup>
    </SettingsSectionShell>
  );
}
