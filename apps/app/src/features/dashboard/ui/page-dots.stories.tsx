import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";

import { PageDots } from "./page-dots";

// DB-4 page indicator (AC5). Dots are keyboard-reachable buttons; edit mode adds
// the add / remove-page affordances. Visual capture is a deliberate human run.

const meta: Meta<typeof PageDots> = {
  title: "Features/dashboard/page-dots",
  component: PageDots,
  decorators: [
    (Story) => (
      <TooltipProvider>
        <div className="flex justify-center p-6">
          <Story />
        </div>
      </TooltipProvider>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof meta>;

/** Three pages, second active — normal mode (dots only). */
export const ThreePages: Story = {
  render: () => {
    const [active, setActive] = useState(1);
    return <PageDots count={3} activeIndex={active} onSelect={setActive} />;
  },
};

/** Edit mode — dots plus add / remove-page controls. */
export const Editing: Story = {
  render: () => {
    const [active, setActive] = useState(0);
    return (
      <PageDots
        count={2}
        activeIndex={active}
        onSelect={setActive}
        editing
        onAddPage={() => {}}
        onRemovePage={() => {}}
      />
    );
  },
};

/** A single page in edit mode — dots still render so a page can be added; remove is disabled. */
export const SinglePageEditing: Story = {
  render: () => (
    <PageDots
      count={1}
      activeIndex={0}
      onSelect={() => {}}
      editing
      onAddPage={() => {}}
      onRemovePage={() => {}}
    />
  ),
};

// HW-6 (studio group 5: dot-hover, switched, arrive, edit). Names on demand:
// hover or focus a dot for its page's name; a page with a "when" is a ring.
const NAMED = [
  { label: "Page 1", when: false },
  { label: "Plan", when: true },
  { label: "Northwind", when: false },
];

/** Three named pages, the second with a "when" (a ring). Hover a dot for its name. */
export const NamesAndRings: Story = {
  render: () => {
    const [active, setActive] = useState(0);
    return <PageDots count={3} activeIndex={active} onSelect={setActive} pages={NAMED} />;
  },
};

/** Arriving on a page its "when" picked: the name and the reason by the dots. */
export const Arrival: Story = {
  render: () => (
    <PageDots
      count={3}
      activeIndex={1}
      onSelect={() => {}}
      pages={NAMED}
      flash="Plan, weekday mornings"
    />
  ),
};

/** A scope that's gone says so once. */
export const ScopeGone: Story = {
  render: () => (
    <PageDots
      count={3}
      activeIndex={2}
      onSelect={() => {}}
      pages={NAMED}
      flash="Northwind was deleted, so this page shows everything now"
    />
  ),
};

/** Edit mode: the page's name by the dots opens the Page box. */
export const EditingNamed: Story = {
  render: () => {
    const [active, setActive] = useState(2);
    const [open, setOpen] = useState(false);
    return (
      <PageDots
        count={3}
        activeIndex={active}
        onSelect={setActive}
        pages={NAMED}
        editing
        onAddPage={() => {}}
        onRemovePage={() => {}}
        onEditPage={() => setOpen((o) => !o)}
        pageBoxOpen={open}
      />
    );
  },
};
