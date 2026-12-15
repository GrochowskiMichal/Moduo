import type { Meta, StoryObj } from "@storybook/react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";

import { WIDGET_TYPES, type WidgetType } from "../engine/types";
import { GalleryDialog } from "./gallery-dialog";

// HW-5 (AC8, H59 a, H84 a) — the add-widget gallery in the expanded view's
// box: categories, the chosen category's widgets, and the chosen one's live
// preview at the size it would have on the page behind (an empty 8×4 grid
// here). `full` shows a full page: "Add to a new page".

// Web availability: everything except the desktop-only email and the replaced kind.
const AVAILABLE: WidgetType[] = WIDGET_TYPES.filter((t) => t !== "email" && t !== "calendar");

function Harness({ available, full }: { available: WidgetType[]; full?: boolean }) {
  const [open, setOpen] = useState(true);
  const [log, setLog] = useState<string>("");
  const grid = useRef<HTMLDivElement | null>(null);
  return (
    <TooltipProvider>
      <div className="flex h-screen flex-col gap-3 p-4">
        <div className="flex items-center gap-3">
          <Button size="sm" onClick={() => setOpen(true)}>
            Open gallery
          </Button>
          {log ? <p className="text-xs text-muted-foreground">{log}</p> : null}
        </div>
        <div ref={grid} className="grid flex-1 grid-cols-8 grid-rows-4 gap-(--panel-gap)" />
        <GalleryDialog
          open={open}
          onOpenChange={setOpen}
          available={available}
          gridRef={grid}
          fits={() => !full}
          onAdd={(type, size) => {
            setLog(`Added ${type} (${size})`);
            return true;
          }}
          onAddToNewPage={(type, size) => setLog(`Added ${type} (${size}) to a new page`)}
          canPlaceAt={() => !full}
          onPlaceAt={(type, size, cell) =>
            setLog(`Placed ${type} (${size}) at ${cell.x},${cell.y}`)
          }
        />
      </div>
    </TooltipProvider>
  );
}

const meta: Meta<typeof Harness> = {
  title: "Features/dashboard/gallery-dialog",
  component: Harness,
  args: { available: AVAILABLE },
};

export default meta;
type Story = StoryObj<typeof meta>;

/** Every web-available widget, by category. */
export const AllTypes: Story = { args: { available: AVAILABLE } };

/** A full page: the chosen widget goes to a new page. */
export const FullPage: Story = { args: { available: AVAILABLE, full: true } };

/** A minimal workspace: only Extras offered. */
export const Filtered: Story = {
  args: { available: ["clock", "weather", "focus-timer", "countdown"] },
};
