// HW-51 — a page with only Agenda on it reads what Agenda draws: your
// calendar and the teammates' calendars that leave it (Today's day line).

import { beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, render } from "@testing-library/react";

const fake = rs.hoisted(() => {
  const state = { calendar: 0, shared: 0 };
  const runtime = {
    calendar: {
      listModule() {
        state.calendar += 1;
        return Promise.resolve({ events: [], accounts: [], degraded: false, truncated: [] });
      },
      sharedWithMe() {
        state.shared += 1;
        return Promise.resolve([]);
      },
    },
  };
  return { state, runtime, auth: { userId: "u1" } };
});

rs.mock("@/lib/runtime", () => ({ getRuntime: () => fake.runtime }));
rs.mock("@/providers/auth-provider", () => ({ useAuth: () => fake.auth }));

import { sessionResources } from "@/lib/resource-cache";

import type { DashboardLayout, WidgetType } from "../engine/types";
import { DashboardDataProvider } from "./dashboard-data-context";

const layout = (type: WidgetType): DashboardLayout => ({
  version: 2,
  pages: [{ id: "home", widgets: [{ id: "a", type, size: "2x2", x: 0, y: 0, config: {} }] }],
});

beforeEach(() => {
  sessionResources.clear();
  fake.state.calendar = 0;
  fake.state.shared = 0;
});

describe("what Agenda reads (HW-51)", () => {
  it("a page with only Agenda on it reads the calendar and the shared calendars", async () => {
    render(
      <DashboardDataProvider layout={layout("agenda")} workspaceId="ws1">
        {null}
      </DashboardDataProvider>,
    );
    await act(async () => {});
    expect(fake.state.calendar).toBe(1);
    expect(fake.state.shared).toBe(1);
    cleanup();
  });

  it("a page without a calendar widget reads neither", async () => {
    render(
      <DashboardDataProvider layout={layout("clock")} workspaceId="ws1">
        {null}
      </DashboardDataProvider>,
    );
    await act(async () => {});
    expect(fake.state.calendar).toBe(0);
    expect(fake.state.shared).toBe(0);
    cleanup();
  });
});
