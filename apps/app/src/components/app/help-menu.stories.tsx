import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";

import { BugReportDialog } from "./bug-report-dialog";
import { GlobalShortcutsDialog } from "./global-shortcuts-dialog";
import { HelpSubmenu, ReportBugButton } from "./help-menu";

const meta: Meta<typeof HelpSubmenu> = {
  title: "Components/app/help-menu",
  component: HelpSubmenu,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Help, as your menu's row (LC-3). Its submenu opens to the left: Docs,
 * Keyboard shortcuts (?), Show me around (in a module with a first-visit modal, AO-10),
 * Contact support. The shortcuts dialog is mounted beside it, as in the app
 * chrome. In the app the row sits in your menu, above Settings.
 */
export const HelpRow: Story = {
  render: () => (
    <div className="flex justify-end p-4">
      <div className="flex w-80 flex-col rounded-md border border-border bg-popover p-1">
        <HelpSubmenu
          className="flex h-(--ctrl-h) w-full items-center gap-2 rounded-md px-2 text-left text-sm text-foreground outline-none hover:bg-state-hover aria-expanded:bg-state-hover"
          onShowMeAround={() => undefined}
          onDone={(after) => after?.()}
        />
      </div>
      <GlobalShortcutsDialog />
    </div>
  ),
};

/** The top bar's Report a bug: opens the form directly. */
export const ReportBug: Story = {
  render: () => (
    <div className="flex justify-end p-4">
      <ReportBugButton />
    </div>
  ),
};

/** Report a bug, open: the form and the app version it attaches. */
export const BugReport: Story = {
  render: function BugReportStory() {
    const [open, setOpen] = useState(true);
    return <BugReportDialog open={open} onOpenChange={setOpen} />;
  },
};
