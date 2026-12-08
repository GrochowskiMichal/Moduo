import { afterEach, describe, expect, it } from "@rstest/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import type {
  AnwHandsOffRuntime,
  AnwWorkspaceState,
  DiHandsOff,
  DiLimits,
} from "../../../lib/runtime.types.anw";
import { DEFAULT_LIMITS } from "../../../lib/runtime.web.anw";
import { checkLimit, checkTime, HandsOffLimits, LIMIT_FIELDS, WorkspaceLimits } from "./hands-off";

function fake(opts: { canAdmin?: boolean } = {}) {
  let di: DiHandsOff = { handsOff: false, playbookNoteId: null, limits: { ...DEFAULT_LIMITS } };
  let ws: AnwWorkspaceState = {
    leaseMinutes: 15,
    pausedAllAt: null,
    canAdmin: opts.canAdmin ?? true,
  };
  const calls: string[] = [];
  const handsOff: AnwHandsOffRuntime = {
    get: async () => di,
    setHandsOff: async (_id, on) => {
      calls.push(`hands-off ${on}`);
      di = { ...di, handsOff: on, playbookNoteId: on ? "note-1" : di.playbookNoteId };
      return di;
    },
    setLimits: async (_id, patch: Partial<DiLimits>) => {
      calls.push(`limits ${JSON.stringify(patch)}`);
      di = { ...di, limits: { ...di.limits, ...patch } };
      return di;
    },
    workspaceState: async () => ws,
    setLeaseMinutes: async (_w, m) => {
      calls.push(`lease ${m}`);
      ws = { ...ws, leaseMinutes: m };
      return ws;
    },
    pauseAll: async (_w, paused) => {
      calls.push(`pause-all ${paused}`);
      ws = { ...ws, pausedAllAt: paused ? "2026-12-01T10:00:00Z" : null };
      return ws;
    },
  };
  return { handsOff, calls };
}

function commit(label: string, value: string) {
  const input = screen.getByLabelText(label) as HTMLInputElement;
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

afterEach(cleanup);

describe("Hands-off and limits", () => {
  it("every limit is editable and validated", async () => {
    const f = fake();
    render(<HandsOffLimits handsOff={f.handsOff} diId="di-1" diName="D.I. Mike" />);
    await screen.findByLabelText("Hands-off");

    for (const field of LIMIT_FIELDS) {
      // Below and above its range: why, and nothing sent.
      for (const bad of [String(field.min - 1), String(field.max + 1), "2.5"]) {
        commit(field.label, bad);
        expect(screen.getByRole("alert").textContent).toBe(
          `Use a whole number from ${field.min} to ${field.max}.`,
        );
      }
      expect(f.calls.filter((c) => c.includes(`"${field.key}"`))).toEqual([]);
      // In range: saved, and the error goes.
      const good = field.max === DEFAULT_LIMITS[field.key] ? field.min : field.max;
      commit(field.label, String(good));
      await waitFor(() =>
        expect(f.calls).toContain(`limits ${JSON.stringify({ [field.key]: good })}`),
      );
      expect(screen.queryByRole("alert")).toBeNull();
    }

    commit("Daily summary at", "25:00");
    expect(screen.getByRole("alert").textContent).toBe("Use a time like 08:00.");
    commit("Daily summary at", "07:30");
    await waitFor(() => expect(f.calls).toContain('limits {"summaryAt":"07:30"}'));

    // The toggle.
    fireEvent.click(screen.getByLabelText("Hands-off"));
    await waitFor(() => expect(f.calls).toContain("hands-off true"));
    expect(await screen.findByText(/follows its playbook note/)).toBeTruthy();
  });

  it("shows the server's words when it refuses a limit", async () => {
    const f = fake();
    f.handsOff.setLimits = async () => {
      throw new Error("A limit is out of range.");
    };
    render(<HandsOffLimits handsOff={f.handsOff} diId="di-1" diName="D.I. Mike" />);
    await screen.findByLabelText("Hands-off");
    commit("Wakes per hour", "9");
    expect((await screen.findByRole("alert")).textContent).toBe("A limit is out of range.");
  });

  it("owners and admins set the lease length and pause every D.I.", async () => {
    const f = fake();
    render(<WorkspaceLimits handsOff={f.handsOff} workspaceId="w1" />);
    await screen.findByLabelText("Lease length");
    commit("Lease length", "4");
    expect(screen.getByRole("alert").textContent).toBe("Use a whole number from 5 to 120.");
    commit("Lease length", "30");
    await waitFor(() => expect(f.calls).toContain("lease 30"));

    fireEvent.click(screen.getByRole("button", { name: "Pause all D.I.s" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(
      Array.from(dialog.querySelectorAll("button")).find(
        (b) => b.textContent === "Pause all D.I.s",
      )!,
    );
    await waitFor(() => expect(f.calls).toContain("pause-all true"));
    fireEvent.click(await screen.findByRole("button", { name: "Resume all D.I.s" }));
    await waitFor(() => expect(f.calls).toContain("pause-all false"));
  });

  it("a member only sees that every D.I. is paused", async () => {
    const f = fake({ canAdmin: false });
    await f.handsOff.pauseAll("w1", true);
    render(<WorkspaceLimits handsOff={f.handsOff} workspaceId="w1" />);
    expect(await screen.findByText(/paused every D.I./)).toBeTruthy();
    expect(screen.queryByLabelText("Lease length")).toBeNull();
    expect(screen.queryByRole("button", { name: "Pause all D.I.s" })).toBeNull();
  });

  it("checks a number and a time", () => {
    expect(checkLimit(" 15 ", 5, 240)).toBe(15);
    expect(checkLimit("", 5, 240)).toBe("Use a whole number from 5 to 240.");
    expect(checkLimit("-1", 0, 50)).toBe("Use a whole number from 0 to 50.");
    expect(checkLimit("0", 0, 50)).toBe(0);
    expect(checkTime("08:00")).toBe("08:00");
    expect(checkTime("8:00")).toBeNull();
  });
});
