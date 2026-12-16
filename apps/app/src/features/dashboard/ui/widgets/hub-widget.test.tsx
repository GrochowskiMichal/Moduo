// HW-30 — the live Hub tile, drawn through the data context: nothing picked
// on a plain page, a client page's Hub with no pick of its own, a pick that
// wins over the page, a deleted client (never its old name), and Pinned item
// at 1×1.
import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, render, screen } from "@testing-library/react";

import type { Company, Contact, ContactsModuleBundle } from "@/features/contacts/model";
import { makeTask } from "@/features/tasks/helpers";
import type { Bucket, Task, TasksModuleBundle } from "@/features/tasks/model";

import {
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../../context/dashboard-data-context";
import { PageScopeProvider } from "../../context/page-scope";
import type { WidgetInstance, WidgetSize } from "../../engine/types";
import type { HubReads } from "../../hub-subject";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import { HubWidget } from "./hub-widget";

afterEach(cleanup);

const company = (over: Partial<Company> = {}): Company =>
  ({
    id: "co1",
    workspaceId: "w",
    ownerId: "u",
    name: "Northwind",
    domains: ["northwind.com"],
    website: null,
    custom: {},
    notesInline: "",
    avatarUrl: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    deletedAt: null,
    ...over,
  }) as Company;

const jonas = {
  id: "c1",
  workspaceId: "w",
  name: "Jonas Schmidt",
  email: "jonas@northwind.com",
  emails: [],
  companyId: "co1",
  status: "active",
  avatarUrl: null,
  deletedAt: null,
} as unknown as Contact;

const book = (companies: Company[] = [company()]): ContactsModuleBundle => ({
  contacts: [jonas],
  companies,
  fieldDefs: [],
  truncated: [],
});

const bucket = {
  id: "b-nw",
  workspaceId: "w",
  ownerId: "u",
  name: "Northwind site",
  isSystem: false,
  group: null,
  position: "a",
  color: null,
  clientCompanyId: "co1",
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
  deletedAt: null,
} as Bucket;

const task = (id: string, title: string): Task => ({
  ...makeTask({ workspaceId: "w", bucketId: "b-nw", title, position: id }),
  id,
  statusCategory: "todo",
});

const TASKS: TasksModuleBundle = {
  buckets: [bucket],
  tasks: [task("t1", "Send the revised scope"), task("t2", "Book the workshop room")],
  tags: [],
  tagLinks: [],
  taskRelations: [],
  truncated: [],
};

const reads = (over: Partial<HubReads> = {}): HubReads => ({
  contacts: book(),
  links: {},
  records: {},
  covered: ["company:co1", "company:co2", "task:t1"],
  ...over,
});

function Live({
  config = {},
  hub = reads(),
  scoped = false,
  size = "2x2",
}: {
  config?: Record<string, unknown>;
  hub?: HubReads;
  scoped?: boolean;
  size?: WidgetSize;
}) {
  const widget: WidgetInstance = { id: "w-hub", type: "hub", size, x: 0, y: 0, config };
  const data = makeMockDashboardData({
    hub: loadedSource(hub),
    tasks: loadedSource(TASKS),
    tasksComplete: true,
  });
  return (
    <DashboardSources value={data}>
      <PageScopeProvider
        value={
          scoped
            ? {
                scope: { kind: "client", id: "co1", entity: "company", label: "Northwind" },
                people: null,
              }
            : null
        }
      >
        <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], size)}>
          <HubWidget widget={widget} size={size} canWrite updateConfig={() => {}} />
        </TileBoxProvider>
      </PageScopeProvider>
    </DashboardSources>
  );
}

describe("the live Hub", () => {
  it("on a plain page with nothing picked, asks what it's about", () => {
    render(<Live />);
    expect(screen.getByText("Pick a client, project or person")).toBeTruthy();
  });

  it("on a client's page, is about that client: its name, open tasks, no meeting booked", () => {
    render(<Live scoped />);
    expect(screen.getAllByText("Northwind").length).toBeGreaterThan(0);
    expect(screen.getByText("Send the revised scope")).toBeTruthy();
    expect(screen.getByText("Book the workshop room")).toBeTruthy();
    expect(screen.getByText("No meeting booked")).toBeTruthy();
  });

  it("its own pick wins over the page", () => {
    const pick = { pinned: { type: "company", id: "co2", label: "Fjord" } };
    const hub = reads({
      contacts: book([company(), company({ id: "co2", name: "Fjord Studio" })]),
    });
    render(<Live scoped config={pick} hub={hub} />);
    expect(screen.getAllByText("Fjord Studio").length).toBeGreaterThan(0);
    expect(screen.queryByText("Send the revised scope")).toBeNull();
  });

  it("a deleted client says so and never shows its old name", () => {
    const pick = { pinned: { type: "company", id: "co1", label: "Northwind" } };
    render(<Live config={pick} hub={reads({ contacts: book([]) })} />);
    expect(screen.getByText("This client was deleted")).toBeTruthy();
    expect(screen.queryByText("Northwind")).toBeNull();
  });

  it("without Contacts access a picked client keeps its picked name, never stuck loading", () => {
    const pick = { pinned: { type: "company", id: "co1", label: "Northwind" } };
    const { container } = render(
      <Live config={pick} hub={reads({ contacts: null, covered: ["company:co1"] })} />,
    );
    expect(screen.getAllByText("Northwind").length).toBeGreaterThan(0);
    expect(container.querySelector('[data-state="loading"]')).toBeNull();
  });

  it("a new pick waits for its own read, never 'deleted' from the last one", () => {
    const pick = { pinned: { type: "note", id: "n-new", label: "Fresh note" } };
    render(<Live config={pick} />);
    expect(screen.queryByText("This note was deleted")).toBeNull();
    expect(screen.queryByText("Fresh note")).toBeNull();
  });

  it("at 1×1 a pinned task is Pinned item: its title, no title row", () => {
    const pick = { pinned: { type: "task", id: "t1", label: "Old title" } };
    render(<Live config={pick} size="1x1" />);
    expect(screen.getAllByText("Send the revised scope").length).toBeGreaterThan(0);
    expect(screen.queryByText("Old title")).toBeNull();
  });
});
