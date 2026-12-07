import type { ReactNode } from "react";

import { Eyebrow } from "../../../components/ui/eyebrow";
import { useAppearance } from "../../../lib/appearance";
import { AccentPicker } from "../appearance/accent-picker";
import { ContrastPicker } from "../appearance/contrast-picker";
import { DensityPicker } from "../appearance/density-picker";
import { FontPicker } from "../appearance/font-picker";
import { RadiusPicker } from "../appearance/radius-picker";
import { SurfacePicker } from "../appearance/surface-picker";
import { TabsPicker } from "../appearance/tabs-picker";
import { TintPicker } from "../appearance/tint-picker";
import { ZoomRow } from "../appearance/zoom-row";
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

// The rows, in the spec's order (specs/themes.md §Where the settings live):
// Surface with Match system, Tint, Contrast, Accent; Font; Density, Radius,
// Tabs and Zoom (desktop). One typeface drives the whole app; there is no
// text-size setting (density is the size axis, zoom the desktop's). Synced
// across devices: surface, Match system, tint, contrast, accent, radius, font.
// Per-device: density, module navigation and zoom.
export function AppearanceSection() {
  const {
    appearance,
    effective,
    setAppearance,
    previewAppearance,
    setContrast,
    setDensity,
    setRadius,
    setFont,
    setTabs,
  } = useAppearance();

  return (
    <SettingsSectionShell
      title="Appearance"
      description="Surface, color, type and layout. Changes preview live against the app behind this modal."
    >
      <p className="text-xs text-muted-foreground">
        Most appearance settings follow you across your devices. Density, module navigation and zoom
        are set per device.
      </p>

      <AppearanceGroup label="Color">
        <SurfacePicker
          appearance={appearance}
          effective={effective}
          // A hand pick turns Match system off (spec §Edge cases).
          onPick={(surface) => setAppearance({ surface, matchSystem: false })}
          onMatchSystem={(matchSystem) => setAppearance({ matchSystem })}
        />
        <TintPicker
          appearance={appearance}
          effective={effective}
          onChange={setAppearance}
          onPreview={previewAppearance}
        />
        <ContrastPicker value={appearance.contrast} onChange={setContrast} />
        <AccentPicker
          appearance={appearance}
          effective={effective}
          onChange={setAppearance}
          onPreview={previewAppearance}
        />
      </AppearanceGroup>

      <AppearanceGroup label="Type">
        <FontPicker value={appearance.font} onChange={setFont} />
      </AppearanceGroup>

      <AppearanceGroup label="Layout">
        <DensityPicker value={appearance.density} onChange={setDensity} />
        <RadiusPicker value={appearance.radius} onChange={setRadius} />
        <TabsPicker value={appearance.tabs} onChange={setTabs} />
        <ZoomRow />
      </AppearanceGroup>
    </SettingsSectionShell>
  );
}
