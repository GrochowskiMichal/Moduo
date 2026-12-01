import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { AnwCloudRuntime, CloudTriggerStatus } from "../../../lib/runtime.types.anw";
import { CloudFallback, routinePrompt } from "./cloud-fallback";

const EMPTY: CloudTriggerStatus = {
  saved: false,
  host: null,
  dailyBudget: 10,
  usedToday: 0,
  lastCalledAt: null,
  runnerSeenAt: null,
};

function fake(initial: CloudTriggerStatus = EMPTY) {
  let status = initial;
  const saves: [string, string, string][] = [];
  const cloud: AnwCloudRuntime = {
    status: async () => status,
    save: async (di, url, token) => {
      saves.push([di, url, token]);
      status = { ...status, saved: true, host: "api.anthropic.com" };
    },
    remove: async () => {
      status = EMPTY;
    },
  };
  return { cloud, saves };
}

afterEach(cleanup);

describe("Cloud fallback row", () => {
  it("shows the routine prompt and saves URL and token without showing the token again", async () => {
    const f = fake();
    render(<CloudFallback cloud={f.cloud} diId="di-1" diName="D.I. Mike" />);
    expect(screen.getByText(/You are D.I. Mike, a delegated identity/)).toBeTruthy();
    expect(routinePrompt("D.I. Mike")).toContain("anw_wakes_pending");

    fireEvent.change(screen.getByLabelText("Trigger URL"), {
      target: {
        value: "https://api.anthropic.com/v1/claude_code/routines/trig_1/fire",
      },
    });
    fireEvent.change(screen.getByLabelText("Token"), {
      target: { value: "sk-secret-token" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save routine" }));

    await waitFor(() => expect(screen.getByText(/Routine on api.anthropic.com/)).toBeTruthy());
    expect(f.saves).toEqual([
      ["di-1", "https://api.anthropic.com/v1/claude_code/routines/trig_1/fire", "sk-secret-token"],
    ]);
    expect((screen.getByLabelText("Token") as HTMLInputElement).value).toBe("");
    expect(document.body.textContent).not.toContain("sk-secret-token");
  });

  it("shows a refused save's words", async () => {
    const f = fake();
    f.cloud.save = async () => {
      throw new Error("Paste the routine's token.");
    };
    render(<CloudFallback cloud={f.cloud} diId="di-1" diName="D.I. Mike" />);
    fireEvent.change(screen.getByLabelText("Trigger URL"), {
      target: { value: "https://api.anthropic.com/x" },
    });
    fireEvent.change(screen.getByLabelText("Token"), {
      target: { value: "x" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save routine" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Paste the routine's token.");
  });
});
