import { afterEach, beforeEach, describe, expect, it } from "@rstest/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { DelegatedIdentity, DiRunnerPort } from "../../../lib/runtime.types.anw";
import { runnerOn } from "../runner/runner-setting";
import { runnerKeyScopes, RunOnThisComputer } from "./run-on-this-computer";

const DI: DelegatedIdentity = {
  id: "di-1",
  workspaceId: "ws-1",
  principalId: "u-1",
  name: "D.I. Mike",
  mandate: { notes: "watch", tasks: "pencil", calendar: "act", contacts: "watch", chat: "act" },
  state: "active",
  requestsFromOthers: "answer",
  handsOff: false,
  createdAt: "",
  updatedAt: "",
  revokedAt: null,
};

function fake(opts: { installed?: boolean } = {}) {
  const calls: string[] = [];
  let key: string | null = null;
  let folder: string | null = null;
  let seat = "default";
  const desktop: DiRunnerPort = {
    check: async (path) => {
      calls.push(`check ${path}`);
      if (opts.installed === false)
        throw new Error("Claude Code isn't installed on this computer.");
      return "2.1.333 (Claude Code)";
    },
    device: async () => "Mike's Mac",
    hasKey: async () => key !== null,
    setKey: async (_d, k) => {
      key = k;
      calls.push(`setKey ${k}`);
    },
    forgetKey: async () => {
      key = null;
    },
    folder: async () => folder,
    pickFolder: async () => {
      folder = "/Users/mike/proj";
      return folder;
    },
    clearFolder: async () => {
      folder = null;
    },
    seats: async () => [{ id: "account2", path: "~/.claude-account2" }],
    seat: async () => seat,
    setSeat: async (_d, s) => {
      seat = s;
      calls.push(`setSeat ${s}`);
    },
    start: async () => {},
    stop: async () => true,
    onLine: () => () => {},
    onExit: () => () => {},
  };
  const created: Record<string, unknown>[] = [];
  const createApiKey = async (input: Record<string, unknown>) => {
    created.push(input);
    return { secret: "moduo_sk_x" } as never;
  };
  return { desktop, createApiKey, calls, created };
}

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("Run on this computer", () => {
  it("turning on checks Claude Code, creates the runner key once and keeps it in the keychain", async () => {
    const f = fake();
    render(
      <RunOnThisComputer
        desktop={f.desktop}
        createApiKey={f.createApiKey}
        workspaceId="ws-1"
        di={DI}
      />,
    );
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(runnerOn("di-1")).toBe(true));
    expect(f.created).toEqual([
      {
        workspaceId: "ws-1",
        name: "Agent runner · Mike's Mac · D.I. Mike",
        scopes: runnerKeyScopes(DI.mandate),
        expiresInDays: null,
        diId: "di-1",
      },
    ]);
    expect(f.calls).toContain("setKey moduo_sk_x");
    expect(document.body.textContent).not.toContain("moduo_sk_x");

    // Off and on again: the key is reused, not created twice.
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(runnerOn("di-1")).toBe(false));
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(runnerOn("di-1")).toBe(true));
    expect(f.created).toHaveLength(1);
  });

  it("asks for Claude Code's path when it isn't found, and stays off", async () => {
    const f = fake({ installed: false });
    render(
      <RunOnThisComputer
        desktop={f.desktop}
        createApiKey={f.createApiKey}
        workspaceId="ws-1"
        di={DI}
      />,
    );
    fireEvent.click(screen.getByRole("switch"));
    await screen.findByRole("alert");
    expect(screen.getByLabelText("Path to Claude Code")).toBeTruthy();
    expect(runnerOn("di-1")).toBe(false);
    expect(f.created).toHaveLength(0);
  });

  it("picks and clears the project folder", async () => {
    const f = fake();
    render(
      <RunOnThisComputer
        desktop={f.desktop}
        createApiKey={f.createApiKey}
        workspaceId="ws-1"
        di={DI}
      />,
    );
    expect(screen.getByText(/None: sessions read nothing/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Choose folder" }));
    await screen.findByText(/may read \/Users\/mike\/proj when you ask it, never for others/);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    await screen.findByText(/None: sessions read nothing/);
  });

  it("each agent picks its seat on this computer, and its model and effort (CREW-6)", async () => {
    const f = fake();
    const patches: unknown[] = [];
    render(
      <RunOnThisComputer
        desktop={f.desktop}
        createApiKey={f.createApiKey}
        workspaceId="ws-1"
        di={{ ...DI, model: "auto", effort: "auto" }}
        setIdentity={async (diId, patch) => {
          patches.push([diId, patch]);
        }}
      />,
    );
    const seat = screen.getByRole("radiogroup", { name: "Seat" });
    // Default and every signed-in profile this computer has.
    within(seat).getByRole("radio", { name: "Default" });
    fireEvent.click(await within(seat).findByRole("radio", { name: "~/.claude-account2" }));
    await waitFor(() => expect(f.calls).toContain("setSeat account2"));

    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Model" })).getByRole("radio", {
        name: "Opus",
      }),
    );
    await waitFor(() => expect(patches).toContainEqual(["di-1", { model: "opus" }]));
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Effort" })).getByRole("radio", {
        name: "High",
      }),
    );
    await waitFor(() => expect(patches).toContainEqual(["di-1", { effort: "high" }]));
  });

  it("the key's scopes follow the mandate", () => {
    expect(runnerKeyScopes(DI.mandate)).toEqual({
      notes: "view",
      tasks: "edit",
      calendar: "edit",
      contacts: "view",
      chat: "edit",
    });
  });
});
