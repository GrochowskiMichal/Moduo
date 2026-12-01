import { RadioGroup, RadioGroupItem } from "../../../components/ui/radio-group";
import { Switch } from "../../../components/ui/switch";
import type { Appearance, EffectiveAppearance, Surface } from "../../../lib/appearance";
import { AppearancePickerRow } from "./picker-row";
import { surfacePreview } from "./swatch-scope";

const OPTIONS: ReadonlyArray<{ value: Surface; label: string }> = [
  { value: "black", label: "Black" },
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
];

const LABEL: Record<Surface, string> = { black: "Black", dark: "Dark", light: "Light" };

type Props = {
  appearance: Appearance;
  effective: EffectiveAppearance;
  /** A hand pick: sets the surface and turns Match system off (spec §Edge cases). */
  onPick: (surface: Surface) => void;
  onMatchSystem: (on: boolean) => void;
};

/** A small window on its own surface: canvas, a panel and the accent. */
function SurfaceSwatch({
  appearance,
  effective,
  surface,
}: {
  appearance: Appearance;
  effective: EffectiveAppearance;
  surface: Surface;
}) {
  const { attributes, style } = surfacePreview(appearance, effective, surface);
  return (
    <span
      {...attributes}
      style={style}
      aria-hidden
      className="flex h-7 w-11 shrink-0 items-end gap-0.5 overflow-hidden rounded-sm border border-border bg-background p-1"
    >
      <span className="flex h-full flex-1 flex-col justify-end rounded-xs border border-border bg-card p-0.5">
        <span className="h-1 w-3 rounded-full bg-primary" />
      </span>
    </span>
  );
}

export function SurfacePicker({ appearance, effective, onPick, onMatchSystem }: Props) {
  // At night Match system shows the chosen dark surface, or Dark when Light is chosen.
  const nightSurface: Surface = appearance.surface === "light" ? "dark" : appearance.surface;
  return (
    <AppearancePickerRow
      title="Surface"
      description={
        appearance.matchSystem
          ? `Follows your system: Light by day, ${LABEL[nightSurface]} at night.`
          : "The background, panels and text of the whole app."
      }
      action={
        <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
          <Switch
            size="sm"
            checked={appearance.matchSystem}
            onCheckedChange={onMatchSystem}
            aria-label="Match system"
          />
          Match system
        </label>
      }
    >
      <RadioGroup
        // What is on screen now: with Match system on it follows the system.
        value={effective.surface}
        onValueChange={(next) => onPick(next as Surface)}
        className="grid grid-cols-1 gap-2 sm:grid-cols-3"
        aria-label="Surface"
      >
        {OPTIONS.map(({ value, label }) => {
          const id = `surface-${value}`;
          const checked = value === effective.surface;
          return (
            <label
              key={value}
              htmlFor={id}
              className={
                checked
                  ? "flex cursor-pointer items-center gap-3 rounded-md border border-foreground/30 bg-state-selected px-3 py-2 transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-selected-hover"
                  : "flex cursor-pointer items-center gap-3 rounded-md border border-border bg-card px-3 py-2 transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-hover"
              }
            >
              <RadioGroupItem
                id={id}
                value={value}
                // Radix fires no change for the checked item; with Match system on,
                // picking the surface already shown still pins it (spec §Edge cases).
                onClick={() => {
                  if (appearance.matchSystem && checked) onPick(value);
                }}
              />
              <SurfaceSwatch appearance={appearance} effective={effective} surface={value} />
              <span className="text-sm text-foreground">{label}</span>
            </label>
          );
        })}
      </RadioGroup>
    </AppearancePickerRow>
  );
}
