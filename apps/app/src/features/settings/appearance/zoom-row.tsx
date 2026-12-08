import { Minus, Plus } from "lucide-react";

import { Button } from "../../../components/ui/button";
import { IconButton } from "../../../components/ui/icon-button";
import { useZoom } from "../../../lib/zoom";
import { AppearancePickerRow } from "./picker-row";

/**
 * Settings → Appearance → Zoom (spec §Zoom, REPLAN 14a): the level between −
 * and +, and Reset when it isn't 100%. Desktop only: in a browser the browser
 * zooms and shows its own indicator, so the row isn't there (AC10).
 */
export function ZoomRow() {
  const zoom = useZoom();
  if (!zoom.supported) return null;
  return (
    <AppearancePickerRow
      title="Zoom"
      tag="This device"
      description="The size of everything in the window. ⌘+ and ⌘− step it, ⌘0 resets it."
    >
      <div className="flex items-center gap-2">
        <IconButton
          icon={Minus}
          label="Zoom out"
          variant="outline"
          disabled={!zoom.canZoomOut}
          onClick={() => void zoom.zoomOut()}
        />
        <output
          aria-label="Zoom level"
          className="w-12 text-center text-sm text-foreground tabular-nums"
        >
          {zoom.percent}%
        </output>
        <IconButton
          icon={Plus}
          label="Zoom in"
          variant="outline"
          disabled={!zoom.canZoomIn}
          onClick={() => void zoom.zoomIn()}
        />
        {zoom.percent !== 100 ? (
          <Button variant="ghost" size="sm" onClick={() => void zoom.reset()}>
            Reset
          </Button>
        ) : null}
      </div>
    </AppearancePickerRow>
  );
}
