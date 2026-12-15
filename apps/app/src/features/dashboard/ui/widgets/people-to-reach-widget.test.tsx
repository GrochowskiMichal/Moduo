// HW-22 — the live People to reach tile, drawn through the data context: the
// merged list, Later and its Undo through the widget's config, and no
// controls for someone who can only view.
import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { Contact } from "@/features/contacts/model";
import type { ReachSignals } from "@/features/contacts/reach";

import {
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
} from "../../context/dashboard-data-context";
import type { WidgetInstance } from "../../engine/types";
import { TileBoxProvider } from "../../kit/tile-box";
import { TILE_BOXES, tileBoxFor } from "../../kit/tile-boxes";
import { PeopleToReachWidget } from "./people-to-reach-widget";

const undo: { last: (() => void) | null } = { last: null };
rs.mock("@/lib/undo-toast", () => ({
  UNDO_TOAST_MS: 8000,
  undoToast: (_label: string, opts: { onUndo: () => void }) => {
    undo.last = opts.onUndo;
  },
}));

afterEach(cleanup);

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

function contact(over: Partial<Contact>): Contact {
  return {
    id: "c0",
    workspaceId: "w",
    ownerId: "u",
    name: "Someone",
    email: null,
    emails: [],
    phone: null,
    phones: [],
    addresses: [],
    urls: [],
    dates: [],
    title: null,
    companyId: null,
    status: "active",
    custom: {},
    isFavorite: false,
    notesInline: "",
    avatarUrl: null,
    createdAt: ago(400),
    updatedAt: ago(0),
    deletedAt: null,
    ...over,
  };
}

const SIGNALS: ReachSignals = {
  contacts: [
    contact({ id: "ewa", name: "Ewa Wójcik", status: "lead", updatedAt: ago(40) }),
    contact({
      id: "jonas",
      name: "Jonas Schmidt",
      email: "jonas@nw.io",
      companyId: "nw",
      updatedAt: ago(45),
    }),
    contact({ id: "fresh", name: "Fresh Face", updatedAt: ago(2) }),
  ],
  companies: [{ id: "nw", name: "Northwind" }],
  followUps: [],
};

const WIDGET: WidgetInstance = {
  id: "w-reach",
  type: "people-to-reach",
  size: "2x2",
  x: 0,
  y: 0,
  config: {},
};

function Live({
  signals,
  canWrite = true,
  updateConfig = () => {},
  widget = WIDGET,
}: {
  signals?: ReachSignals;
  canWrite?: boolean;
  updateConfig?: (patch: Record<string, unknown>) => void;
  widget?: WidgetInstance;
}) {
  const tile = (
    <TileBoxProvider box={tileBoxFor(TILE_BOXES[2], "2x2")}>
      <PeopleToReachWidget
        widget={widget}
        size="2x2"
        canWrite={canWrite}
        updateConfig={updateConfig}
      />
    </TileBoxProvider>
  );
  if (!signals) return tile;
  return (
    <DashboardSources value={makeMockDashboardData({ peopleToReach: loadedSource(signals) })}>
      {tile}
    </DashboardSources>
  );
}

describe("the live tile", () => {
  it("draws outside a data provider: nobody to reach, quietly", () => {
    render(<Live />);
    expect(screen.getByText("You're in touch with everyone")).toBeTruthy();
  });

  it("shows the merged list from the data context, the reason first", () => {
    render(<Live signals={SIGNALS} />);
    expect(screen.getByText("Ewa Wójcik")).toBeTruthy();
    expect(screen.getByText("Lead quiet for 5 weeks")).toBeTruthy();
    expect(screen.getByText("Jonas Schmidt")).toBeTruthy();
    expect(screen.getByText("Last talked 6 weeks ago")).toBeTruthy();
    expect(screen.getByText("Northwind")).toBeTruthy();
    expect(screen.queryByText("Fresh Face")).toBeNull();
  });

  it("Write only for someone with an address; Later saves a week in the config", () => {
    const updateConfig = rs.fn();
    render(<Live signals={SIGNALS} updateConfig={updateConfig} />);
    // Ewa has no address: Later only. Jonas has both.
    expect(screen.getAllByRole("button", { name: /^Write to / })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Write to Jonas Schmidt" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Later: hide Ewa Wójcik for a week" }));
    expect(updateConfig).toHaveBeenCalledTimes(1);
    const patch = updateConfig.mock.calls[0]![0] as { later: Record<string, string> };
    expect(Object.keys(patch.later)).toEqual(["ewa"]);
  });

  it("Undo reads the tile's config as it is then, so a second Later survives", () => {
    const updateConfig = rs.fn();
    const { rerender } = render(<Live signals={SIGNALS} updateConfig={updateConfig} />);
    fireEvent.click(screen.getByRole("button", { name: "Later: hide Ewa Wójcik for a week" }));
    const undoEwa = undo.last!;
    const first = updateConfig.mock.calls[0]![0] as { later: Record<string, string> };
    // The layout saves Ewa's Later; then Jonas is put off too.
    rerender(
      <Live
        signals={SIGNALS}
        updateConfig={updateConfig}
        widget={{ ...WIDGET, config: { later: first.later } }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Later: hide Jonas Schmidt for a week" }));
    const second = updateConfig.mock.calls[1]![0] as { later: Record<string, string> };
    expect(Object.keys(second.later).sort()).toEqual(["ewa", "jonas"]);
    rerender(
      <Live
        signals={SIGNALS}
        updateConfig={updateConfig}
        widget={{ ...WIDGET, config: { later: second.later } }}
      />,
    );
    undoEwa();
    const undone = updateConfig.mock.calls[2]![0] as { later: Record<string, string> };
    expect(Object.keys(undone.later)).toEqual(["jonas"]);
  });

  it("leaves out someone put off with Later", () => {
    const until = new Date(Date.now() + 3 * DAY).toISOString().slice(0, 10);
    render(<Live signals={SIGNALS} widget={{ ...WIDGET, config: { later: { ewa: until } } }} />);
    expect(screen.queryByText("Ewa Wójcik")).toBeNull();
    expect(screen.getByText("Jonas Schmidt")).toBeTruthy();
  });

  it("someone who can only view has no Write or Later; rows still open", () => {
    render(<Live signals={SIGNALS} canWrite={false} />);
    expect(screen.queryByRole("button", { name: /^Write/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Later/ })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Jonas Schmidt, Last talked 6 weeks ago, Northwind" }),
    ).toBeTruthy();
  });
});
