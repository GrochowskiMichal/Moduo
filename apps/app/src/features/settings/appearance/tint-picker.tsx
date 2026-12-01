import { Check } from "lucide-react";

import {
  type Appearance,
  APPEARANCE_OPTIONS,
  type EffectiveAppearance,
  type TintChoice,
} from "../../../lib/appearance";
import { TINT_AMOUNT_CAP, TINT_PRESETS } from "../../../lib/theme-model";
import { cn } from "../../../lib/utils";
import { AppearancePickerRow } from "./picker-row";
import { SliderLine } from "./slider-line";
import { onSwatchKeyDown, swatchTabIndex } from "./swatch-keys";
import { customSwatchStyle } from "./swatch-scope";

const LABEL: Record<TintChoice, string> = {
  neutral: "Neutral",
  sand: "Sand",
  rust: "Rust",
  olive: "Olive",
  forest: "Forest",
  teal: "Teal",
  slate: "Slate",
  indigo: "Indigo",
  plum: "Plum",
  custom: "Custom",
};

type Props = {
  appearance: Appearance;
  effective: EffectiveAppearance;
  /** Store and push (a pick, a slider release). */
  onChange: (patch: Partial<Appearance>) => void;
  /** Apply live without pushing (a slider drag). */
  onPreview: (patch: Partial<Appearance>) => void;
};

/**
 * Custom starts from the preset it replaces, so picking it changes nothing
 * until a slider moves; from Neutral (no hue) it keeps the stored values.
 */
function pickPatch(appearance: Appearance, next: TintChoice): Partial<Appearance> {
  if (next !== "custom" || appearance.tint === "custom") return { tint: next };
  const from = TINT_PRESETS[appearance.tint];
  if (from.amount === 0) return { tint: "custom" };
  return { tint: "custom", tintHue: from.hue, tintAmount: from.amount };
}

export function TintPicker({ appearance, effective, onChange, onPreview }: Props) {
  const custom = appearance.tint === "custom";
  return (
    <AppearancePickerRow
      title="Tint"
      description="A hue across panels, menus, borders and secondary text."
    >
      <div
        role="radiogroup"
        aria-label="Tint"
        className="grid grid-cols-5 gap-x-2 gap-y-3 sm:grid-cols-10"
        onKeyDown={(event) =>
          onSwatchKeyDown(event, APPEARANCE_OPTIONS.tint, appearance.tint, (tint) =>
            onChange(pickPatch(appearance, tint)),
          )
        }
      >
        {APPEARANCE_OPTIONS.tint.map((tint) => {
          const checked = tint === appearance.tint;
          const spectrum = tint === "custom" && !checked;
          return (
            <button
              key={tint}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={swatchTabIndex(checked)}
              onClick={() => onChange(pickPatch(appearance, tint))}
              className="group flex flex-col items-center gap-1.5 rounded-md py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span
                // Each swatch is a tint scope on the surface shown now (scoped preview).
                data-tint={tint}
                style={
                  tint === "custom" && checked
                    ? customSwatchStyle(appearance, effective, "tint")
                    : undefined
                }
                aria-hidden
                className={cn(
                  "grid size-8 place-items-center rounded-full border text-foreground transition-transform",
                  spectrum ? "bg-(image:--hue-track)" : "bg-muted",
                  checked ? "border-foreground/30" : "border-border group-hover:scale-105",
                )}
              >
                {checked ? (
                  <Check className="size-4" />
                ) : spectrum ? null : (
                  // The tint is faint on a well by design; the secondary text it
                  // also colours (1.3× the chroma, lighter) shows the hue.
                  <span className="size-3 rounded-full bg-muted-foreground" />
                )}
              </span>
              <span
                className={cn("text-xs", checked ? "text-foreground" : "text-muted-foreground")}
              >
                {LABEL[tint]}
              </span>
            </button>
          );
        })}
      </div>
      {custom ? (
        <div className="flex flex-col gap-2">
          <SliderLine
            label="Hue"
            thumbLabel="Tint hue"
            track="hue"
            min={0}
            max={359}
            step={1}
            value={appearance.tintHue}
            onPreview={(tintHue) => onPreview({ tintHue })}
            onCommit={(tintHue) => onChange({ tintHue })}
          />
          <SliderLine
            label="Amount"
            thumbLabel="Tint amount"
            min={0}
            max={TINT_AMOUNT_CAP}
            step={0.01}
            value={appearance.tintAmount}
            output={`${Math.round((appearance.tintAmount / TINT_AMOUNT_CAP) * 100)}%`}
            valueText={(amount) => `${Math.round((amount / TINT_AMOUNT_CAP) * 100)}%`}
            onPreview={(tintAmount) => onPreview({ tintAmount })}
            onCommit={(tintAmount) => onChange({ tintAmount })}
          />
        </div>
      ) : null}
    </AppearancePickerRow>
  );
}
