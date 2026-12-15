// HW-3 — an unset widget shows one "Set up" (AC7, H19), which opens its
// settings in the expanded view. Nothing else on the tile asks for setup.

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";

import type { IllustrationKey } from "./illustrations";
import { useTileActions } from "./tile-actions";
import { WidgetState } from "./widget-state";

export const SET_UP_LABEL = "Set up";

export interface SetUpStateProps {
  /** What it needs, in the widget's words ("Pick a city"). No full stop. */
  title: string;
  /** A quiet second line, when the tile has room. */
  detail?: string;
  /** One of the kit's drawings, or the widget's own paths in the 96 × 72 frame. */
  illustration?: IllustrationKey | ReactNode;
  /**
   * Draw the button (default). A face too narrow for it (Weather at 1×1 in the
   * small windows, under 160 px inside) leaves it out: a click on the tile
   * still opens the expanded view, settings and all.
   */
  showButton?: boolean;
}

/** The unset state: centred, a line drawing, the widget's words and one "Set up". */
export function SetUpState({
  title,
  detail,
  illustration = "empty",
  showButton = true,
}: SetUpStateProps) {
  const { openSettings } = useTileActions();
  return (
    <WidgetState
      kind="empty"
      title={title}
      detail={detail}
      illustration={illustration}
      action={
        showButton ? (
          <Button type="button" variant="secondary" size="sm" onClick={openSettings}>
            {SET_UP_LABEL}
          </Button>
        ) : undefined
      }
    />
  );
}
