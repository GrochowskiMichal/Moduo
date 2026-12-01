import { Slider } from "../../../components/ui/slider";

type Props = {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  track?: "default" | "hue";
  /** Shown at the end of the line (Amount's percentage); Hue shows none. */
  output?: string;
  /** Every drag tick: applies live, no push. */
  onPreview: (value: number) => void;
  /** Release or a key step: stores and pushes once. */
  onCommit: (value: number) => void;
};

/** One labelled Custom slider (round-2 prototype: "Hue" and "Amount" beside their tracks). */
export function SliderLine({
  label,
  value,
  min,
  max,
  step,
  track,
  output,
  onPreview,
  onCommit,
}: Props) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-14 shrink-0 text-xs text-muted-foreground">{label}</span>
      <Slider
        thumbLabel={label}
        track={track}
        min={min}
        max={max}
        step={step}
        value={[value]}
        onValueChange={([next]) => {
          if (next !== undefined) onPreview(next);
        }}
        onValueCommit={([next]) => {
          if (next !== undefined) onCommit(next);
        }}
      />
      <output className="w-10 shrink-0 text-right text-xs text-foreground tabular-nums">
        {output}
      </output>
    </div>
  );
}
