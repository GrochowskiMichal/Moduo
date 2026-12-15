import type { Meta, StoryObj } from "@storybook/react";

import { FocusExpandedView } from "./focus-parts";
import { FOCUS_ACTIONS_NOOP, FOCUS_SAMPLE, rowsOf } from "./focus-sample";

// HW-10 — Focus's expanded view body (studio-group1.js `expanded1`): the whole
// queue as two-line rows, the first checked, the third highlighted (the row
// the tile was clicked on), and "Add a task to your queue".

const meta: Meta = {
  title: "Features/dashboard/Focus expanded",
  parameters: { layout: "fullscreen" },
};
export default meta;

export const Expanded: StoryObj = {
  render: () => (
    <div className="w-(--home-expanded-w) bg-card px-4 pt-2.5 pb-4">
      <FocusExpandedView
        rows={rowsOf(FOCUS_SAMPLE, [0])}
        actions={FOCUS_ACTIONS_NOOP}
        canWrite
        item="t2"
        onAdd={() => Promise.resolve(true)}
      />
    </div>
  ),
};
