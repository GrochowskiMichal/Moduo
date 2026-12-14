import { SegmentedControl } from "../../../components/ui/segmented-control";
import type { Contrast } from "../../../lib/appearance";
import { AppearancePickerRow } from "./picker-row";

// The spec's order (§Contrast): Standard, High, then Match system (the default).
const ITEMS: Array<{ value: Contrast; label: string }> = [
  { value: "standard", label: "Standard" },
  { value: "high", label: "High" },
  { value: "system", label: "Match system" },
];

type Props = {
  value: Contrast;
  onChange: (value: Contrast) => void;
};

export function ContrastPicker({ value, onChange }: Props) {
  return (
    <AppearancePickerRow
      title="Contrast"
      description="High makes borders, hairlines and secondary text stronger. Match system follows Increase contrast."
    >
      <SegmentedControl
        aria-label="Contrast"
        value={value}
        onValueChange={(next) => onChange(next as Contrast)}
        items={ITEMS}
        className="self-start"
      />
    </AppearancePickerRow>
  );
}
