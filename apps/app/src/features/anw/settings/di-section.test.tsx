// ANW-2 (specs/anw-v1.md §Product behavior 1, AC3): Settings → Delegated
// identity drives the D.I. lifecycle — create with a mandate per module,
// change it, pause, resume, revoke — and lists every other member's D.I.
// read-only, with whom each acts for.

import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { TooltipProvider } from "../../../components/ui/tooltip";
import type { DelegatedIdentity, DiMandate } from "../../../lib/runtime.types.anw";
import { DEFAULT_MANDATE, DiSectionView } from "./di-section";

afterEach(cleanup);

const ME = "u-mike";
const NORA = "u-nora";

function di(over: Partial<DelegatedIdentity> = {}): DelegatedIdentity {
  return {
    id: "di-mike",
    workspaceId: "w1",
    principalId: ME,
    name: "D.I. Mike",
    mandate: { ...DEFAULT_MANDATE },
    state: "active",
    requestsFromOthers: "answer",
    handsOff: false,
    createdAt: "2026-11-30T10:00:00Z",
    updatedAt: "2026-11-30T10:00:00Z",
    revokedAt: null,
    ...over,
  };
}

const NORAS = di({
  id: "di-nora",
  principalId: NORA,
  name: "D.I. Nora",
  state: "paused",
  mandate: { ...DEFAULT_MANDATE, notes: "act" },
});

/** A fake ANW port over an in-memory list, like the server answers it. */
function fakeRuntime(initial: DelegatedIdentity[]) {
  let list = [...initial];
  const put = (next: DelegatedIdentity) => {
    list =
      next.state === "revoked"
        ? list.filter((d) => d.id !== next.id)
        : list.map((d) => (d.id === next.id ? next : d));
    return next;
  };
  const mine = (id: string) => {
    const found = list.find((d) => d.id === id);
    if (!found) throw new Error("D.I. not found.");
    return found;
  };
  const anw = {
    isEnabled: rs.fn(async () => true),
    listDis: rs.fn(async () => [...list]),
    createDi: rs.fn(async (_ws: string, mandate?: Partial<DiMandate>) => {
      const created = di({ mandate: { ...DEFAULT_MANDATE, ...mandate } });
      list = [created, ...list];
      return created;
    }),
    setDiMandate: rs.fn(async (id: string, mandate: Partial<DiMandate>) =>
      put({ ...mine(id), mandate: { ...mine(id).mandate, ...mandate } }),
    ),
    pauseDi: rs.fn(async (id: string) => put({ ...mine(id), state: "paused" })),
    resumeDi: rs.fn(async (id: string) => put({ ...mine(id), state: "active" })),
    revokeDi: rs.fn(async (id: string) =>
      put({ ...mine(id), state: "revoked", revokedAt: "2026-11-30T11:00:00Z" }),
    ),
  };
  return { anw };
}

const MEMBERS = [
  { userId: ME, displayName: "Mike Grochowski" },
  { userId: NORA, displayName: "Nora Lind" },
];

function renderView(runtime: ReturnType<typeof fakeRuntime>) {
  return render(
    <TooltipProvider>
      <DiSectionView runtime={runtime} workspaceId="w1" userId={ME} members={MEMBERS} />
    </TooltipProvider>,
  );
}

/** The segment `level` in the mandate control for `module`. */
function segment(moduleLabel: string, level: "Watch" | "Pencil" | "Act") {
  const group = screen.getByRole("radiogroup", { name: `${moduleLabel} mandate` });
  return within(group).getByRole("radio", { name: level });
}

describe("DiSectionView", () => {
  it("create, set mandate, pause and revoke from Settings", async () => {
    const runtime = fakeRuntime([NORAS]);
    renderView(runtime);

    // No D.I. yet: the empty state, the defaults, and Create.
    expect(
      await screen.findByText("Your D.I. acts for you in this workspace under its own name"),
    ).toBeTruthy();
    expect(segment("Tasks", "Pencil").getAttribute("aria-checked")).toBe("true");
    expect(segment("Calendar", "Pencil").getAttribute("aria-checked")).toBe("true");
    expect(segment("Notes", "Watch").getAttribute("aria-checked")).toBe("true");
    expect(segment("Contacts", "Watch").getAttribute("aria-checked")).toBe("true");
    expect(segment("Chat", "Watch").getAttribute("aria-checked")).toBe("true");

    // Pick Act for Notes before creating; the create carries it.
    fireEvent.click(segment("Notes", "Act"));
    fireEvent.click(screen.getByRole("button", { name: "Create my D.I." }));
    await waitFor(() => expect(runtime.anw.createDi).toHaveBeenCalledTimes(1));
    expect(runtime.anw.createDi.mock.calls[0]).toEqual([
      "w1",
      { ...DEFAULT_MANDATE, notes: "act" },
    ]);

    // Mine is shown by its name, with its mandate.
    expect(await screen.findByRole("heading", { name: "D.I. Mike" })).toBeTruthy();
    expect(segment("Notes", "Act").getAttribute("aria-checked")).toBe("true");

    // Change one module: only that module is sent.
    fireEvent.click(segment("Tasks", "Act"));
    await waitFor(() =>
      expect(runtime.anw.setDiMandate).toHaveBeenCalledWith("di-mike", { tasks: "act" }),
    );
    await waitFor(() => expect(segment("Tasks", "Act").getAttribute("aria-checked")).toBe("true"));

    // Pause, then resume.
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() => expect(runtime.anw.pauseDi).toHaveBeenCalledWith("di-mike"));
    expect(await screen.findByRole("button", { name: "Resume" })).toBeTruthy();
    expect(
      within(screen.getByRole("region", { name: "My D.I." })).getByText("Paused"),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    await waitFor(() => expect(runtime.anw.resumeDi).toHaveBeenCalledWith("di-mike"));
    expect(await screen.findByRole("button", { name: "Pause" })).toBeTruthy();

    // Revoke asks first; cancelling keeps it.
    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(runtime.anw.revokeDi).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    const confirm = await screen.findByRole("alertdialog");
    fireEvent.click(within(confirm).getByRole("button", { name: "Revoke D.I. Mike" }));
    await waitFor(() => expect(runtime.anw.revokeDi).toHaveBeenCalledWith("di-mike"));

    // Revoked: back to the empty state, so a new one can be made.
    expect(await screen.findByRole("button", { name: "Create my D.I." })).toBeTruthy();
  });

  it("lists others read-only, with whom each acts for", async () => {
    const runtime = fakeRuntime([di(), NORAS]);
    renderView(runtime);

    const others = await screen.findByRole("list", { name: "Other members' D.I.s" });
    const row = within(others).getByRole("listitem");
    expect(within(row).getByText("D.I. Nora")).toBeTruthy();
    expect(within(row).getByText("Acts for Nora Lind")).toBeTruthy();
    expect(within(row).getByText("Paused")).toBeTruthy();
    expect(within(row).getByText(/Notes: Act/)).toBeTruthy();
    // Read-only: no controls in another member's row.
    expect(within(row).queryByRole("button")).toBeNull();
    expect(within(row).queryByRole("radio")).toBeNull();
    // Mine isn't repeated among the others.
    expect(within(others).queryByText("D.I. Mike")).toBeNull();
  });

  it("shows the server's words when an action is refused", async () => {
    const runtime = fakeRuntime([di()]);
    runtime.anw.pauseDi.mockImplementationOnce(async () => {
      throw new Error("Not available in this workspace.");
    });
    renderView(runtime);
    fireEvent.click(await screen.findByRole("button", { name: "Pause" }));
    expect(await screen.findByText("Not available in this workspace.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
  });
});
