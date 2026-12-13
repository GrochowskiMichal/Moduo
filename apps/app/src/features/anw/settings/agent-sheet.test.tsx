// CREW-4 (specs/anw-crew.md AC8, AC13, frame 2A): the New agent / Edit agent
// sheet. Save sends the name, role, colour, face and the preset's mandate; an
// edit sends only what changed; a server refusal shows under Name; Remove asks
// first and calls revoke. Presets set the whole mandate; Custom shows the
// per-module levels under More.

import { DI_MANDATE_PRESETS, type DiRequestPolicy } from "@contracts/vocabularies";
import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { TooltipProvider } from "../../../components/ui/tooltip";
import type { DelegatedIdentity, DiIdentity, DiMandate } from "../../../lib/runtime.types.anw";
import type { WorkspaceApiKey } from "../../../lib/runtime.types.workspace";
import { type CrewSectionRuntime, CrewSectionView } from "./crew-section";

afterEach(cleanup);

const ME = "u-mike";
const NORA = "u-nora";

function agent(over: Partial<DelegatedIdentity> = {}): DelegatedIdentity {
  return {
    id: "di-kestrel",
    workspaceId: "w1",
    principalId: ME,
    name: "Kestrel",
    color: "teal",
    face: "f3",
    role: "Pricing pages",
    model: "auto",
    effort: "auto",
    mandate: { ...DI_MANDATE_PRESETS.builder },
    state: "active",
    requestsFromOthers: "answer",
    handsOff: false,
    createdAt: "2026-12-13T10:00:00Z",
    updatedAt: "2026-12-13T10:00:00Z",
    revokedAt: null,
    ...over,
  };
}

const KESTREL = agent();
const WREN = agent({ id: "di-wren", name: "Wren", role: null, color: "blue", face: "f1", model: "sonnet" });
const JUNO = agent({ id: "di-juno", name: "Juno", role: "Build tracking", color: "amber", face: "f5" });
const ATLAS = agent({
  id: "di-atlas",
  principalId: NORA,
  name: "Atlas",
  role: "Design QA",
  color: "violet",
  face: "f7",
  mandate: { ...DI_MANDATE_PRESETS.assistant },
});
const PIP = agent({
  id: "di-pip",
  principalId: NORA,
  name: "Pip",
  role: "Calendar",
  color: "pink",
  face: "f9",
  state: "paused",
  mandate: { ...DI_MANDATE_PRESETS.observer },
});

const MEMBERS = [
  { userId: ME, displayName: "Mike Grochowski" },
  { userId: NORA, displayName: "Nora Lind" },
];

type BoardRow = { id: string; availableNow: boolean };

function key(over: Partial<WorkspaceApiKey>): WorkspaceApiKey {
  return {
    id: "k1",
    workspaceId: "w1",
    name: "Claude Desktop",
    keyPrefix: "mdo_abc",
    scopes: {},
    createdBy: ME,
    createdAt: "2026-12-13T10:00:00Z",
    lastUsedAt: null,
    expiresAt: null,
    includePrivateChat: false,
    oauthClientId: null,
    oauthClientDomain: null,
    oauthClientScheme: null,
    diId: null,
    ...over,
  } as WorkspaceApiKey;
}

/** A fake ANW port over an in-memory list, answering like the server. */
function fakeRuntime(
  initial: DelegatedIdentity[],
  opts: { board?: BoardRow[]; leases?: string[]; keys?: WorkspaceApiKey[] } = {},
) {
  let list = [...initial];
  const put = (next: DelegatedIdentity) => {
    list =
      next.state === "revoked"
        ? list.filter((d) => d.id !== next.id)
        : list.map((d) => (d.id === next.id ? next : d));
    return next;
  };
  const find = (id: string) => {
    const found = list.find((d) => d.id === id);
    if (!found) throw new Error("Agent not found.");
    return found;
  };
  const anw = {
    isEnabled: rs.fn(async () => true),
    listDis: rs.fn(async () => [...list]),
    createDi: rs.fn(
      async (_ws: string, mandate?: Partial<DiMandate>, identity?: DiIdentity) => {
        if (list.filter((d) => d.principalId === ME).length >= 5) {
          throw new Error("You have 5 agents");
        }
        const name = identity?.name ?? "Mike's agent";
        const created = agent({
          id: `di-${name.toLowerCase()}`,
          name,
          role: identity?.role ?? null,
          color: identity?.color ?? null,
          face: identity?.face ?? "f1",
          mandate: { ...DI_MANDATE_PRESETS.assistant, ...mandate },
        });
        list = [created, ...list];
        return created;
      },
    ),
    setDiIdentity: rs.fn(async (id: string, patch: DiIdentity) => {
      const cur = find(id);
      return put({
        ...cur,
        ...patch,
        role: "role" in patch ? (patch.role ?? null) : cur.role,
      });
    }),
    setDiMandate: rs.fn(async (id: string, mandate: Partial<DiMandate>) =>
      put({ ...find(id), mandate: { ...find(id).mandate, ...mandate } }),
    ),
    pauseDi: rs.fn(async (id: string) => put({ ...find(id), state: "paused" })),
    resumeDi: rs.fn(async (id: string) => put({ ...find(id), state: "active" })),
    revokeDi: rs.fn(async (id: string) =>
      put({ ...find(id), state: "revoked", revokedAt: "2026-12-13T11:00:00Z" }),
    ),
    setDiRequests: rs.fn(async (id: string, requests: DiRequestPolicy) =>
      put({ ...find(id), requestsFromOthers: requests }),
    ),
    board: rs.fn(async () => ({
      channelId: null,
      dis: (opts.board ?? []).map((b) => ({
        id: b.id,
        principalId: list.find((d) => d.id === b.id)?.principalId ?? ME,
        name: list.find((d) => d.id === b.id)?.name ?? "",
        availableNow: b.availableNow,
      })),
      leases: (opts.leases ?? []).map((diId, i) => ({
        entityType: "task" as const,
        entityId: `t${i}`,
        title: "A task",
        diId,
        diName: list.find((d) => d.id === diId)?.name ?? "",
        expiresAt: "2099-01-01T00:00:00Z",
      })),
      approvals: [],
      questions: [],
    })),
  };
  const workspace = {
    listApiKeys: rs.fn(async () => opts.keys ?? []),
    createApiKey: rs.fn(),
  };
  return { anw, workspace };
}

function renderView(runtime: ReturnType<typeof fakeRuntime>) {
  return render(
    <TooltipProvider>
      <CrewSectionView
        runtime={runtime as unknown as CrewSectionRuntime}
        workspaceId="w1"
        userId={ME}
        members={MEMBERS}
      />
    </TooltipProvider>,
  );
}

/** The card of one of my agents. */
async function card(name: string) {
  const mine = await screen.findByRole("list", { name: "Your crew" });
  return within(mine).findByRole("listitem", { name });
}

/** The option `label` in the segmented control or radio group `group`. */
function choice(scope: HTMLElement, group: string, label: string) {
  return within(within(scope).getByRole("radiogroup", { name: group })).getByRole("radio", {
    name: label,
  });
}

async function openNew() {
  fireEvent.click((await screen.findAllByRole("button", { name: "New agent" }))[0]!);
  return screen.findByRole("dialog", { name: "New agent" });
}

async function openEdit(name: string) {
  fireEvent.click(within(await card(name)).getByRole("button", { name: `Edit ${name}` }));
  return screen.findByRole("dialog", { name: `Edit ${name}` });
}

function currentFace(sheet: HTMLElement): string {
  const pressed = within(sheet).getByRole("button", { name: /^Face \d+$/, pressed: true });
  return `f${pressed.getAttribute("aria-label")!.replace("Face ", "")}`;
}

describe("AgentSheet", () => {
  it("create, edit, remove", async () => {
    const runtime = fakeRuntime([WREN]);
    renderView(runtime);

    // Create: a suggested unused name, an unused face, the next free colour, Builder.
    let sheet = await openNew();
    const name = within(sheet).getByLabelText("Name") as HTMLInputElement;
    expect(name.value.length).toBeGreaterThanOrEqual(2);
    expect(name.value.toLowerCase()).not.toBe("wren");
    expect(currentFace(sheet)).not.toBe("f1");
    expect(choice(sheet, "Colour", "Green").getAttribute("aria-checked")).toBe("true");
    expect(choice(sheet, "Preset", "Builder").getAttribute("aria-checked")).toBe("true");
    const role = within(sheet).getByLabelText(/^Role/) as HTMLInputElement;
    expect(role.placeholder).toBe("What it's for, e.g. Inbox triage");
    expect(within(sheet).getByText("Optional")).toBeTruthy();

    fireEvent.change(name, { target: { value: "Kestrel" } });
    fireEvent.change(role, { target: { value: "Pricing pages" } });
    fireEvent.click(choice(sheet, "Colour", "Teal"));
    const before = currentFace(sheet);
    fireEvent.click(within(sheet).getByRole("button", { name: "Next face" }));
    const face = currentFace(sheet);
    expect(face).not.toBe(before);
    fireEvent.click(choice(sheet, "Preset", "Observer"));
    const reads = runtime.anw.listDis.mock.calls.length;
    fireEvent.click(within(sheet).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(runtime.anw.createDi).toHaveBeenCalledTimes(1));
    expect(runtime.anw.createDi.mock.calls[0]).toEqual([
      "w1",
      DI_MANDATE_PRESETS.observer,
      { name: "Kestrel", role: "Pricing pages", color: "teal", face },
    ]);
    expect(runtime.anw.setDiRequests).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "New agent" })).toBeNull());
    expect(await card("Kestrel")).toBeTruthy();
    // The crew is read again for the rest of the app.
    await waitFor(() => expect(runtime.anw.listDis.mock.calls.length).toBeGreaterThan(reads));

    // Edit: only the changed fields go; clearing the role sends null.
    sheet = await openEdit("Kestrel");
    expect(choice(sheet, "Preset", "Observer").getAttribute("aria-checked")).toBe("true");
    fireEvent.change(within(sheet).getByLabelText(/^Role/), { target: { value: "" } });
    fireEvent.click(choice(sheet, "Preset", "Assistant"));
    fireEvent.click(within(sheet).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(runtime.anw.setDiIdentity).toHaveBeenCalledWith("di-kestrel", { role: null }),
    );
    await waitFor(() =>
      expect(runtime.anw.setDiMandate).toHaveBeenCalledWith("di-kestrel", {
        tasks: "pencil",
        calendar: "pencil",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // Nothing changed: Save sends nothing.
    sheet = await openEdit("Kestrel");
    fireEvent.click(within(sheet).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(runtime.anw.setDiIdentity).toHaveBeenCalledTimes(1);
    expect(runtime.anw.setDiMandate).toHaveBeenCalledTimes(1);

    // Remove asks first; Cancel keeps it.
    sheet = await openEdit("Kestrel");
    fireEvent.click(within(sheet).getByRole("button", { name: "Remove" }));
    let ask = await screen.findByRole("alertdialog");
    expect(
      within(ask).getByText(
        "Its connections stop, its open proposals and questions are cancelled, and its history keeps the name.",
      ),
    ).toBeTruthy();
    expect(within(ask).getByText("Remove Kestrel?")).toBeTruthy();
    fireEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(runtime.anw.revokeDi).not.toHaveBeenCalled();

    fireEvent.click(within(sheet).getByRole("button", { name: "Remove" }));
    ask = await screen.findByRole("alertdialog");
    fireEvent.click(within(ask).getByRole("button", { name: "Remove Kestrel" }));
    await waitFor(() => expect(runtime.anw.revokeDi).toHaveBeenCalledWith("di-kestrel"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const mine = await screen.findByRole("list", { name: "Your crew" });
    await waitFor(() => expect(within(mine).queryByRole("listitem", { name: "Kestrel" })).toBeNull());
  });

  it("shows a server refusal under Name and keeps the sheet open", async () => {
    const runtime = fakeRuntime([WREN]);
    runtime.anw.createDi.mockImplementationOnce(async () => {
      throw new Error("Name taken in this workspace");
    });
    renderView(runtime);
    const sheet = await openNew();
    const name = within(sheet).getByLabelText("Name") as HTMLInputElement;
    fireEvent.change(name, { target: { value: "Atlas" } });
    fireEvent.click(within(sheet).getByRole("button", { name: "Save" }));
    const error = await within(sheet).findByText("Name taken in this workspace");
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(name.getAttribute("aria-describedby") ?? "").toContain(error.id);
    expect(screen.getByRole("dialog", { name: "New agent" })).toBeTruthy();
  });

  it("checks the name's length before sending", async () => {
    const runtime = fakeRuntime([]);
    renderView(runtime);
    const sheet = await openNew();
    fireEvent.change(within(sheet).getByLabelText("Name"), { target: { value: " K " } });
    fireEvent.click(within(sheet).getByRole("button", { name: "Save" }));
    expect(await within(sheet).findByText("2 to 24 characters")).toBeTruthy();
    expect(runtime.anw.createDi).not.toHaveBeenCalled();
  });

  it("Custom shows the per-module levels under More; a mandate matching no preset opens as Custom", async () => {
    const custom = agent({ mandate: { ...DI_MANDATE_PRESETS.builder, chat: "pencil" } });
    const runtime = fakeRuntime([custom]);
    renderView(runtime);
    let sheet = await openEdit("Kestrel");
    expect(choice(sheet, "Preset", "Custom").getAttribute("aria-checked")).toBe("true");
    fireEvent.click(choice(sheet, "Preset", "Builder"));
    fireEvent.click(within(sheet).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(runtime.anw.setDiMandate).not.toHaveBeenCalled();

    sheet = await openEdit("Kestrel");
    fireEvent.click(choice(sheet, "Preset", "Custom"));
    // Custom opens More with a level per module.
    fireEvent.click(choice(sheet, "Contacts mandate", "Act"));
    fireEvent.click(within(sheet).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(runtime.anw.setDiMandate).toHaveBeenCalledWith("di-kestrel", { contacts: "act" }),
    );
  });

  it("pauses and resumes from the footer", async () => {
    const runtime = fakeRuntime([KESTREL]);
    renderView(runtime);
    let sheet = await openEdit("Kestrel");
    fireEvent.click(within(sheet).getByRole("button", { name: "Pause" }));
    await waitFor(() => expect(runtime.anw.pauseDi).toHaveBeenCalledWith("di-kestrel"));
    sheet = await screen.findByRole("dialog", { name: "Edit Kestrel" });
    fireEvent.click(await within(sheet).findByRole("button", { name: "Resume" }));
    await waitFor(() => expect(runtime.anw.resumeDi).toHaveBeenCalledWith("di-kestrel"));
  });

  it("Requests from others: May act asks first, and Save sends it", async () => {
    const runtime = fakeRuntime([KESTREL]);
    renderView(runtime);
    const sheet = await openEdit("Kestrel");
    expect(choice(sheet, "Requests from others", "Answer only").getAttribute("aria-checked")).toBe(
      "true",
    );
    fireEvent.click(choice(sheet, "Requests from others", "May act"));
    let ask = await screen.findByRole("alertdialog");
    fireEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(choice(sheet, "Requests from others", "Answer only").getAttribute("aria-checked")).toBe(
      "true",
    );
    fireEvent.click(choice(sheet, "Requests from others", "May act"));
    ask = await screen.findByRole("alertdialog");
    fireEvent.click(within(ask).getByRole("button", { name: "Allow May act" }));
    await waitFor(() =>
      expect(choice(sheet, "Requests from others", "May act").getAttribute("aria-checked")).toBe(
        "true",
      ),
    );
    fireEvent.click(within(sheet).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(runtime.anw.setDiRequests).toHaveBeenCalledWith("di-kestrel", "act"),
    );
    expect(runtime.anw.setDiIdentity).not.toHaveBeenCalled();
  });

  it("lists the agent's connections", async () => {
    const runtime = fakeRuntime([KESTREL], {
      keys: [
        key({ id: "k1", name: "Claude Desktop", diId: KESTREL.id }),
        key({ id: "k2", name: "My own key", diId: null }),
      ],
    });
    renderView(runtime);
    const sheet = await openEdit("Kestrel");
    const list = await within(sheet).findByRole("list", { name: "Connections" });
    expect(within(list).getByText("Claude Desktop")).toBeTruthy();
    expect(within(list).queryByText("My own key")).toBeNull();
  });
});
