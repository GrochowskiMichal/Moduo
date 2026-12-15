import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";

import { type PagePatch, updatePage } from "../engine/pages";
import type { DashboardLayout, DashboardPage } from "../engine/types";
import { PageBox } from "./page-box";

// HW-6 Page box (H86 a; studio group 5 frames `pagebox`, `scope-pick`, `when`):
// above the page dots in edit mode. The About search lists the workspace's
// projects, clients, people and tags (here only the story's members).

const meta: Meta<typeof PageBox> = {
  title: "Features/dashboard/page-box",
  component: PageBox,
  decorators: [
    (Story) => (
      <div className="relative h-160 w-240">
        <Story />
      </div>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof meta>;

function Live({ page, pickFirst = false }: { page: DashboardPage; pickFirst?: boolean }) {
  const [layout, setLayout] = useState<DashboardLayout>({ version: 2, pages: [page] });
  const current = layout.pages[0]!;
  return (
    <PageBox
      page={current}
      pickFirst={pickFirst}
      onPatch={(patch: PagePatch) => setLayout((l) => updatePage(l, current.id, patch))}
      onClose={() => {}}
    />
  );
}

/** A client's page, any time: the name defaults to the client's. */
export const AboutAClient: Story = {
  render: () => (
    <Live
      page={{
        id: "p",
        scope: { kind: "client", id: "c1", label: "Northwind", entity: "company" },
        widgets: [],
      }}
    />
  ),
};

/** Set times: weekday mornings. */
export const SetTimes: Story = {
  render: () => (
    <Live
      page={{
        id: "p",
        name: "Plan",
        when: { kind: "times", days: [1, 2, 3, 4, 5], from: "07:00", to: "12:00" },
        widgets: [],
      }}
    />
  ),
};

/** A page just added: it opens on what it's about. */
export const Picking: Story = {
  render: () => <Live page={{ id: "p", widgets: [] }} pickFirst />,
};
