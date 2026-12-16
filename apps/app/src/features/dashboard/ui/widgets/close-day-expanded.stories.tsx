import type { Meta, StoryObj } from "@storybook/react";

import { CloseDayExpandedView } from "./close-day-parts";
import { ACTIONS, CLOSE } from "./close-day-sample";

// HW-16 — Close the day's expanded view body (studio-group1.js `expanded1`,
// the close body): every open thing as a two-line row with its step, the
// third highlighted (the row the tile was clicked on), and the button under
// them.

const meta: Meta = {
  title: "Features/dashboard/Close the day expanded",
  parameters: { layout: "fullscreen" },
};
export default meta;

export const Expanded: StoryObj = {
  render: () => (
    <div className="w-(--home-expanded-w) bg-card px-4 pt-2.5 pb-4">
      <CloseDayExpandedView
        items={CLOSE}
        actions={ACTIONS}
        closedAt={null}
        canWrite
        canAddNotes
        item={CLOSE[2]?.key}
      />
    </div>
  ),
};
