// TS-3b: Home's data is one context per source, so a task change re-renders
// the task widgets only.

import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, render } from "@testing-library/react";
import { memo } from "react";

import {
  DashboardSources,
  loadedSource,
  makeMockDashboardData,
  TASK_STORE_KINDS,
  useDashboardSource,
} from "./dashboard-data-context";

afterEach(cleanup);

describe("Home's data per source (TS-3b)", () => {
  it("a task change re-renders a task reader, never an Email reader", () => {
    const draws = { tasks: 0, email: 0 };
    const TasksReader = memo(function TasksReader() {
      draws.tasks += useDashboardSource("tasks").data.tasks.length >= 0 ? 1 : 0;
      return null;
    });
    const EmailReader = memo(function EmailReader() {
      draws.email += useDashboardSource("email").data.accounts.length >= 0 ? 1 : 0;
      return null;
    });
    const base = makeMockDashboardData();
    const tree = (
      <>
        <TasksReader />
        <EmailReader />
      </>
    );
    const view = render(<DashboardSources value={base}>{tree}</DashboardSources>);
    expect(draws).toEqual({ tasks: 1, email: 1 });
    const next = {
      ...base,
      tasks: loadedSource({ ...base.tasks.data, tasks: [] }),
    };
    view.rerender(<DashboardSources value={next}>{tree}</DashboardSources>);
    expect(draws).toEqual({ tasks: 2, email: 1 });
  });
});

describe("which tiles hold the workspace's task store", () => {
  it("Deadlines reads tasks, so a page with only Deadlines on it loads them (HW-14)", () => {
    expect(TASK_STORE_KINDS).toContain("deadlines");
    for (const kind of ["focus", "today", "focus-timer", "upcoming", "team"] as const) {
      expect(TASK_STORE_KINDS).toContain(kind);
    }
  });

  it("On my plate reads tasks, your Focus and their waits, so a page with only it loads them (HW-21)", () => {
    expect(TASK_STORE_KINDS).toContain("on-my-plate");
  });

  it("Waiting on reads tasks and their waits, so a page with only Waiting on loads them (HW-20)", () => {
    expect(TASK_STORE_KINDS).toContain("waiting-on");
  });

  it("Quick capture reads the projects, so its line and button name the page's project (HW-45)", () => {
    expect(TASK_STORE_KINDS).toContain("quick-capture");
  });
});

describe("what Agenda reads (HW-51)", () => {
  it("a page with only Agenda on it loads the task store, for its work sessions", () => {
    expect(TASK_STORE_KINDS).toContain("agenda");
  });
});

describe("what Up next reads (HW-13)", () => {
  it("a page with only Up next on it loads the task store", () => {
    expect(TASK_STORE_KINDS).toContain("up-next");
  });
});
