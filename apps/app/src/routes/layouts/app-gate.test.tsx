import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, render } from "@testing-library/react";

import { AppGate } from "./app-gate";

const h = rs.hoisted(() => ({
  ensureTrial: rs.fn((_token: string | null) => Promise.resolve(true)),
  extendTrialIfEligible: rs.fn((_token: string | null) => Promise.resolve()),
  refreshPlanTier: rs.fn(() => Promise.resolve()),
  auth: {
    isSignedIn: true,
    loading: false,
    accessToken: "tok",
    userId: "u1",
  },
}));

rs.mock("@tanstack/react-router", () => ({ Navigate: () => null }));
rs.mock("../../components/app/app-chrome", () => ({ AppChrome: () => null }));
rs.mock("../../providers/workspace-provider", () => ({
  WorkspaceProvider: ({ children }: { children: unknown }) => children,
  useWorkspace: () => ({ loading: true, workspaces: [] }),
}));
rs.mock("../../providers/auth-provider", () => ({
  useAuth: () => ({ ...h.auth, refreshPlanTier: h.refreshPlanTier }),
}));
rs.mock("../../features/billing/checkout", () => ({
  ensureTrial: h.ensureTrial,
  extendTrialIfEligible: h.extendTrialIfEligible,
}));

const KEY = "moduo:trial_checked:u1";

/** One app launch: mount the gate, let the trial request settle, then close the app. */
async function launch() {
  render(<AppGate />);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  cleanup();
}

beforeEach(() => {
  h.ensureTrial.mockReset();
  window.localStorage.clear();
});

afterEach(() => cleanup());

describe("AppGate trial bootstrap (EB-3 AC6)", () => {
  it("a failed trial start is asked again next launch", async () => {
    h.ensureTrial.mockImplementation(() => Promise.resolve(false));
    await launch();
    expect(h.ensureTrial).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(KEY)).toBeNull();

    await launch();
    expect(h.ensureTrial).toHaveBeenCalledTimes(2);
    expect(window.localStorage.getItem(KEY)).toBeNull();

    h.ensureTrial.mockImplementation(() => Promise.resolve(true));
    await launch();
    expect(h.ensureTrial).toHaveBeenCalledTimes(3);
    expect(window.localStorage.getItem(KEY)).toBe("1");
  });

  it("a 2xx start is never asked again", async () => {
    h.ensureTrial.mockImplementation(() => Promise.resolve(true));
    await launch();
    expect(h.ensureTrial).toHaveBeenCalledTimes(1);
    expect(h.ensureTrial.mock.calls[0]?.[0]).toBe("tok");
    expect(window.localStorage.getItem(KEY)).toBe("1");

    await launch();
    await launch();
    expect(h.ensureTrial).toHaveBeenCalledTimes(1);
  });
});
