import type { Meta, StoryObj } from "@storybook/react";
import { ChevronRight, Inbox } from "lucide-react";

import { TagAddButton, TagChip, TagChipList } from "../../../components/tag-chip";
import { AtThreeDensities } from "../../../components/ui/kit-densities";
import { Separator } from "../../../components/ui/separator";
import { AssigneeAvatar } from "./assignee-avatar";
import { EnergyIcon, PriorityIcon } from "./level-icons";
import { StatusIcon } from "./status-icon";

/**
 * The small pieces React Tasks draws, each under the data-slot the native gallery's "Tasks glyphs"
 * page gives its twin (specs/native-visual-parity.md NV-5), so the NF-32 measures
 * (`e2e/tests/visual/native-parity.spec.ts`, `apps/native/crates/gallery/tests/parity.rs`)
 * compare them one for one. A wrapper's slot measures the element it wraps (`inline-flex`).
 */
const meta: Meta = {
  title: "Features/tasks/primitives",
};

export default meta;
type Story = StoryObj<typeof meta>;

const ANNA = {
  userId: "u-anna",
  name: "Anna Kowalska",
  fullName: "Anna Kowalska",
  avatarUrl: null,
  isMe: false,
  canTakeTasks: true,
};

/** The breadcrumb crumb's classes (`task-detail-header.tsx`, `crumb`). */
const CRUMB =
  "flex min-h-(--ctrl-h-sm) min-w-0 shrink items-center gap-1.5 rounded-md px-1.5 py-0.5 font-sans text-xs text-muted-foreground";

function Glyphs() {
  return (
    <div className="flex flex-col items-start gap-3">
      <div className="flex items-center gap-1.5">
        <TagChip name="deep-work" color="blue" />
        <span data-slot="tag-chip-md" className="inline-flex">
          <TagChip name="deep-work" color="blue" size="md" onRemove={() => {}} />
        </span>
        <span data-slot="tag-chip-active" className="inline-flex">
          <TagChip name="ops" color="green" active />
        </span>
        <TagAddButton size="sm" />
        <span data-slot="tag-add-md" className="inline-flex">
          <TagAddButton size="md" />
        </span>
      </div>
      <div className="flex items-center">
        <span
          data-slot="tag-dot"
          className="tag-dot size-1.5 shrink-0 rounded-full"
          data-label="blue"
        />
      </div>
      <TagChipList
        max={2}
        tags={[
          { id: "a", name: "design", color: "blue" },
          { id: "b", name: "ops", color: "green" },
          { id: "c", name: "q4", color: "amber" },
          { id: "d", name: "later", color: null },
        ]}
      />
      <nav aria-label="Location" className="flex min-w-0 flex-nowrap items-center gap-0.5">
        <span data-slot="breadcrumb-crumb" className={CRUMB}>
          <Inbox className="size-icon-xs shrink-0" aria-hidden />
          <span className="min-w-0 truncate text-left">Inbox</span>
        </span>
        <span data-slot="breadcrumb-separator" className="inline-flex">
          <ChevronRight className="size-icon-xs shrink-0 text-muted-foreground/60" aria-hidden />
        </span>
        <span className={CRUMB}>
          <span className="min-w-0 truncate text-left">Backlog</span>
        </span>
      </nav>
      <div className="flex items-center gap-2 text-muted-foreground">
        <span data-slot="status-icon" className="inline-flex">
          <StatusIcon category="in_progress" />
        </span>
        <span data-slot="priority-icon" className="inline-flex">
          <PriorityIcon level="medium" />
        </span>
        <span data-slot="energy-icon" className="inline-flex">
          <EnergyIcon level="high" />
        </span>
        <span data-slot="assignee-avatar" className="inline-flex">
          <AssigneeAvatar assignee={ANNA} size="icon" />
        </span>
        <span data-slot="assignee-avatar-sm" className="inline-flex">
          <AssigneeAvatar assignee={ANNA} size="sm" />
        </span>
      </div>
      <div className="flex h-(--ctrl-h) items-center">
        <span>View</span>
        {/* plan-view-header.tsx ToolbarSeparator */}
        <Separator
          data-slot="toolbar-separator"
          orientation="vertical"
          className="mx-1 bg-hairline data-[orientation=vertical]:h-4"
        />
        <span>New</span>
      </div>
    </div>
  );
}

export const Default: Story = { render: () => <Glyphs /> };

export const Densities: Story = {
  render: () => <AtThreeDensities>{() => <Glyphs />}</AtThreeDensities>,
};
