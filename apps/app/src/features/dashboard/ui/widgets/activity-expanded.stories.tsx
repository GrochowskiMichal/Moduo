import type { Meta, StoryObj } from "@storybook/react";

import { ActivityExpandedView } from "./activity-parts";
import { ACTIVITY_ROWS } from "./activity-sample";

// HW-35 — Activity's expanded view body (studio-group3.js `expanded3`): every
// row as one line, where it happened beside the time, under its day, the
// first highlighted (the row the tile was clicked on).

const meta: Meta = {
  title: "Features/dashboard/Activity expanded",
  parameters: { layout: "fullscreen" },
};
export default meta;

export const Expanded: StoryObj = {
  render: () => (
    <div className="w-(--home-expanded-w) bg-card px-4 pt-2.5 pb-4">
      <ActivityExpandedView rows={ACTIVITY_ROWS} item={ACTIVITY_ROWS[0]?.id} onOpen={() => {}} />
    </div>
  ),
};
