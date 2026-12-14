import { Check } from "lucide-react";

import { Tooltip, TooltipContent, TooltipTrigger } from "../../../components/ui/tooltip";
import {
  type Accent,
  type Appearance,
  APPEARANCE_OPTIONS,
  type EffectiveAppearance,
} from "../../../lib/appearance";
import { ACCENT_PRESETS } from "../../../lib/theme-model";
import { cn } from "../../../lib/utils";
import { AppearancePickerRow } from "./picker-row";
import { SliderLine } from "./slider-line";
import { onSwatchKeyDown, swatchTabIndex } from "./swatch-keys";
import { customSwatchStyle } from "./swatch-scope";

// Mono leads: it's the default and the app's native monochrome look. The row
// order is the spec's (§Accents), from ACCENT_PRESET_IDS, then Custom.
const LABEL: Record<Accent, string> = {
  mono: "Mono",
  blue: "Blue",
  violet: "Violet",
  pink: "Pink",
  red: "Red",
  amber: "Amber",
  green: "Green",
  teal: "Teal",
  custom: "Custom",
};

type Props = {
  appearance: Appearance;
  effective: EffectiveAppearance;
  onChange: (patch: Partial<Appearance>) => void;
  onPreview: (patch: Partial<Appearance>) => void;
};

/** Custom starts on the preset's hue it replaces; from Mono it keeps the stored hue. */
function pickPatch(appearance: Appearance, next: Accent): Partial<Appearance> {
  if (next !== "custom" || appearance.accent === "custom") return { accent: next };
  const hue = ACCENT_PRESETS[appearance.accent];
  return hue === null ? { accent: "custom" } : { accent: "custom", accentHue: hue };
}

export function AccentPicker({ appearance, effective, onChange, onPreview }: Props) {
  const custom = appearance.accent === "custom";
  return (
    <AppearancePickerRow
      title="Accent"
      description="Primary color for buttons, focus rings, and selections."
    >
      <div
        role="radiogroup"
        aria-label="Accent"
        className="grid grid-cols-5 gap-3 sm:grid-cols-9"
        onKeyDown={(event) =>
          onSwatchKeyDown(event, APPEARANCE_OPTIONS.accent, appearance.accent, (accent) =>
            onChange(pickPatch(appearance, accent)),
          )
        }
      >
        {APPEARANCE_OPTIONS.accent.map((accent) => {
          const checked = accent === appearance.accent;
          const spectrum = accent === "custom" && !checked;
          return (
            <Tooltip key={accent}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  tabIndex={swatchTabIndex(checked)}
                  aria-label={LABEL[accent]}
                  // Each swatch is an accent scope on the surface shown now (scoped preview).
                  data-accent={accent}
                  style={
                    accent === "custom" && checked
                      ? customSwatchStyle(appearance, effective, "accent")
                      : undefined
                  }
                  onClick={() => onChange(pickPatch(appearance, accent))}
                  // A neutral ring: inside its own accent scope, --ring is the swatch's own
                  // colour. The inner gap in the panel colour keeps it apart from a fill
                  // close to the text colour (Mono), as on every filled control (themes call 24).
                  className={cn(
                    "grid size-10 place-items-center rounded-full border text-primary-foreground outline-none transition-transform focus-visible:ring-2 focus-visible:ring-foreground focus-visible:inset-ring-2 focus-visible:inset-ring-card",
                    spectrum ? "bg-(image:--hue-track)" : "bg-primary",
                    checked ? "border-foreground/30" : "border-border hover:scale-105",
                  )}
                >
                  {checked ? <Check className="size-4" aria-hidden /> : null}
                </button>
              </TooltipTrigger>
              <TooltipContent>{LABEL[accent]}</TooltipContent>
            </Tooltip>
          );
        })}
      </div>
      {custom ? (
        <SliderLine
          label="Hue"
          thumbLabel="Accent hue"
          track="hue"
          min={0}
          max={359}
          step={1}
          value={appearance.accentHue}
          onPreview={(accentHue) => onPreview({ accentHue })}
          onCommit={(accentHue) => onChange({ accentHue })}
        />
      ) : null}
    </AppearancePickerRow>
  );
}
