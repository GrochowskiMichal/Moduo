// CREW-4 (specs/anw-crew.md AC8, frame 1): Settings → Crew lists my agents
// (up to five) with their status, and every other member's crew read-only.
// The fake port answers like the server; the status comes from the Board read
// (a lease held is Running, a runner seen in 2 minutes is Idle, else Offline).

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

describe("CrewSectionView", () => {
  it("roster, limit, others read-only", async () => {
    const runtime = fakeRuntime([KESTREL, WREN, JUNO, ATLAS, PIP], {
      board: [
        { id: KESTREL.id, availableNow: true },
        { id: WREN.id, availableNow: true },
        { id: JUNO.id, availableNow: false },
        { id: ATLAS.id, availableNow: true },
      ],
      leases: [KESTREL.id],
    });
    renderView(runtime);

    expect(await screen.findByRole("heading", { name: "Crew" })).toBeTruthy();
    expect(await screen.findByText("Your crew · 3 of 5")).toBeTruthy();

    const kestrel = await card("Kestrel");
    expect(within(kestrel).getByText("Pricing pages")).toBeTruthy();
    expect(await within(kestrel).findByText("Running")).toBeTruthy();
    expect(await within(await card("Wren")).findByText("Idle")).toBeTruthy();
    expect(await within(await card("Juno")).findByText("Offline")).toBeTruthy();
    // An empty role shows no role line and no placeholder.
    expect(within(await card("Wren")).queryByText(/What it's for/)).toBeNull();
    // The model chip.
    expect(within(await card("Wren")).getByText("Sonnet")).toBeTruthy();

    // Under five: the dashed tile and the header button both create.
    const news = screen.getAllByRole("button", { name: "New agent" });
    expect(news.length).toBe(2);
    for (const b of news) expect((b as HTMLButtonElement).disabled).toBe(false);

    // Nora's crew: read-only rows with role, preset chip and status.
    const noras = screen.getByRole("list", { name: "Nora's crew" });
    const atlas = within(noras).getByRole("listitem", { name: "Atlas" });
    expect(within(atlas).getByText("Design QA")).toBeTruthy();
    expect(within(atlas).getByText("Assistant")).toBeTruthy();
    expect(await within(atlas).findByText("Idle")).toBeTruthy();
    const pip = within(noras).getByRole("listitem", { name: "Pip" });
    expect(within(pip).getByText("Observer")).toBeTruthy();
    expect(within(pip).getByText("Paused")).toBeTruthy();
    expect(within(noras).queryByRole("button")).toBeNull();
    expect(within(noras).queryByRole("radio")).toBeNull();
    expect(within(noras).queryByText("Kestrel")).toBeNull();
  });

  it("at five, the New tile is gone and the button is disabled with the hint", async () => {
    const five = ["Kestrel", "Wren", "Juno", "Lark", "Finch"].map((name, i) =>
      agent({ id: `di-${i}`, name }),
    );
    renderView(fakeRuntime(five));
    expect(await screen.findByText("Your crew · 5 of 5")).toBeTruthy();
    const news = screen.getAllByRole("button", { name: "New agent" });
    expect(news.length).toBe(1);
    expect((news[0] as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("You have 5 agents. Remove one to add another.")).toBeTruthy();
  });

  it("without agents, one line and Create your first agent", async () => {
    renderView(fakeRuntime([ATLAS]));
    expect(
      await screen.findByText(
        "Agents work for you in Moduo under their own names. Each can only do what you can.",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Create your first agent" }));
    expect(await screen.findByRole("dialog", { name: "New agent" })).toBeTruthy();
  });

  it("pauses and resumes from the card menu", async () => {
    const runtime = fakeRuntime([KESTREL]);
    renderView(runtime);
    const open = async () => {
      const trigger = within(await card("Kestrel")).getByRole("button", {
        name: "Kestrel actions",
      });
      fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: "mouse" });
    };
    await open();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Pause" }));
    await waitFor(() => expect(runtime.anw.pauseDi).toHaveBeenCalledWith("di-kestrel"));
    expect(await within(await card("Kestrel")).findByText("Paused")).toBeTruthy();

    await open();
    fireEvent.click(await screen.findByRole("menuitem", { name: "Resume" }));
    await waitFor(() => expect(runtime.anw.resumeDi).toHaveBeenCalledWith("di-kestrel"));
  });

  it("shows how many connections each agent has", async () => {
    renderView(
      fakeRuntime([KESTREL, WREN], {
        keys: [key({ id: "k1", diId: KESTREL.id }), key({ id: "k2", name: "Mine", diId: null })],
      }),
    );
    expect(await within(await card("Kestrel")).findByText(/1 connection\b/)).toBeTruthy();
    expect(await within(await card("Wren")).findByText(/No connections/)).toBeTruthy();
  });

  it("shows the server's words when an action is refused", async () => {
    const runtime = fakeRuntime([KESTREL]);
    runtime.anw.pauseDi.mockImplementationOnce(async () => {
      throw new Error("Not available in this workspace.");
    });
    renderView(runtime);
    fireEvent.pointerDown(
      within(await card("Kestrel")).getByRole("button", { name: "Kestrel actions" }),
      { button: 0, ctrlKey: false, pointerType: "mouse" },
    );
    fireEvent.click(await screen.findByRole("menuitem", { name: "Pause" }));
    expect(await screen.findByText("Not available in this workspace.")).toBeTruthy();
  });
});
