// "Acts as: me / D.I. Mike" (ANW-3, specs/anw-v1.md §Product behavior 2): the
// one choice the OAuth consent screen and the New API key dialog share. Drawn
// only when I have an active D.I. in an ANW workspace; its default is the D.I.

import { useId } from "react";

import { SegmentedControl } from "../../components/ui/segmented-control";
import type { ActsAs } from "./my-di";

export function ActsAsField({
  diName,
  value,
  onChange,
  hint,
  disabled = false,
}: {
  /** My D.I.'s name, "D.I. Mike". */
  diName: string;
  value: ActsAs;
  onChange: (next: ActsAs) => void;
  /** What the choice means here, under it. */
  hint?: string;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium text-foreground" aria-hidden>
        Acts as
      </span>
      <SegmentedControl
        size="sm"
        aria-label="Acts as"
        aria-describedby={hint ? `${id}-hint` : undefined}
        value={value}
        disabled={disabled}
        items={[
          { value: "me", label: "Me" },
          { value: "di", label: diName },
        ]}
        onValueChange={(next) => onChange(next === "me" ? "me" : "di")}
      />
      {hint ? (
        <span id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </span>
      ) : null}
    </div>
  );
}
