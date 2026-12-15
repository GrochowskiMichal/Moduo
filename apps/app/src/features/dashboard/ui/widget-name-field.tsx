// HW-7 — a widget's Name field (H17 b, H89 a; the studio's g5settings), first
// in its settings. Its own chunk: settings aren't needed at first paint, and
// Home's first load has no room to spare (expanded-view.tsx loads it).

import { useId, useState } from "react";

import { Eyebrow } from "@/components/ui/eyebrow";
import { Input } from "@/components/ui/input";

import { NAME_MAX } from "../widget-settings";

/** Saved as you type, so the live tile beside it follows. Blank means the kind's own name. */
export function WidgetNameField({
  value,
  kindLabel,
  onChange,
}: {
  value: string;
  kindLabel: string;
  onChange: (name: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <Eyebrow asChild>
        <label htmlFor={id}>Name</label>
      </Eyebrow>
      <Input
        id={id}
        size="sm"
        className="max-w-70"
        value={draft}
        placeholder={kindLabel}
        maxLength={NAME_MAX}
        aria-describedby={`${id}-hint`}
        onChange={(e) => {
          setDraft(e.target.value);
          onChange(e.target.value);
        }}
      />
      <p id={`${id}-hint`} className="text-xs text-subtle-foreground">
        Shown in the title row. Clear it to use {kindLabel}.
      </p>
    </div>
  );
}
