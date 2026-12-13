// CREW-5 (specs/anw-crew.md AC9, C15): Acts as is a list, Me first, then each
// of my live agents with its face, name, role and preset. The default is the
// agent I bound most recently (the newest of my keys with a D.I.), a paused
// agent is drawn but can't be picked, and the create sends the picked id.
import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { TooltipProvider } from "../../components/ui/tooltip";
import type { WorkspaceApiKey } from "../../lib/runtime";
import type { DelegatedIdentity } from "../../lib/runtime.types.anw";

const mocks = rs.hoisted(() => {
  const workspace = {
    listApiKeys: rs.fn(),
    createApiKey: rs.fn(),
    setApiKeyScopes: rs.fn(),
    setApiKeyPrivateChat: rs.fn(),
    revokeApiKey: rs.fn(),
    disconnectApp: rs.fn(),
    renameApiKey: rs.fn(),
    getMcpEndpoint: () => "https://example.supabase.co/functions/v1/moduo-mcp",
  };
  const chat = { isEnabled: rs.fn(() => Promise.resolve(true)) };
  const anw = { isEnabled: rs.fn(() => Promise.resolve(true)), listDis: rs.fn() };
  const ownerWs = { id: "w1", name: "Studio", role: "owner" as const };
  return {
    workspace,
    anw,
    auth: { runtime: { workspace, chat, anw }, userId: "u-me" },
    ws: {
      current: {
        selectedWorkspace: ownerWs,
        myPerms: [] as string[],
        members: [] as Array<Record<string, unknown>>,
        workspaces: [] as Array<Record<string, unknown>>,
        anwEnabled: true,
        can: (_key: string): boolean => true,
      },
    },
    toast: { success: rs.fn(), error: rs.fn() },
  };
});

rs.mock("../../providers/auth-provider", () => ({ useAuth: () => mocks.auth }));
rs.mock("../../providers/workspace-provider", () => ({ useWorkspace: () => mocks.ws.current }));
rs.mock("sonner", () => ({ toast: mocks.toast }));

import { ApiKeysSection } from "../settings/sections/api-keys-section";
import { ActsAsField } from "./acts-as-field";
import { agentLine, boundDiId, defaultActsAs, myAgents, presetLabel } from "./my-di";

afterEach(cleanup);

const BUILDER = { tasks: "act", notes: "act", calendar: "watch", contacts: "watch", chat: "watch" };
const ASSISTANT = {
  tasks: "pencil",
  calendar: "pencil",
  notes: "watch",
  contacts: "watch",
  chat: "watch",
};

function agent(id: string, name: string, over: Partial<DelegatedIdentity> = {}): DelegatedIdentity {
  return {
    id,
    workspaceId: "w1",
    principalId: "u-me",
    name,
    face: "f1",
    color: null,
    role: null,
    mandate: { ...BUILDER } as DelegatedIdentity["mandate"],
    state: "active",
    requestsFromOthers: "answer",
    handsOff: false,
    createdAt: "2026-12-01T10:00:00Z",
    updatedAt: "2026-12-01T10:00:00Z",
    revokedAt: null,
    ...over,
  };
}

const KESTREL = agent("di-k", "Kestrel", {
  role: "Pricing pages",
  createdAt: "2026-12-01T09:00:00Z",
});
const WREN = agent("di-w", "Wren", {
  mandate: { ...ASSISTANT } as DelegatedIdentity["mandate"],
  createdAt: "2026-12-02T09:00:00Z",
});
const JUNO = agent("di-j", "Juno", { state: "paused", createdAt: "2026-12-03T09:00:00Z" });
const GONE = agent("di-g", "Gone", { state: "revoked", revokedAt: "2026-12-04T00:00:00Z" });
const ANNAS = agent("di-a", "Atlas", { principalId: "u-anna" });

function key(over: Partial<WorkspaceApiKey>): WorkspaceApiKey {
  return {
    id: "k1",
    workspaceId: "w1",
    name: "Claude",
    keyPrefix: "moduo_sk_000000",
    scopes: { tasks: "view" },
    createdBy: "u-me",
    createdAt: "2026-12-05T00:00:00Z",
    lastUsedAt: null,
    expiresAt: null,
    includePrivateChat: false,
    oauthClientId: null,
    oauthClientDomain: null,
    oauthClientScheme: null,
    diId: null,
    ...over,
  };
}

describe("Me or any agent: the pure half", () => {
  it("my agents are my live ones, oldest first; others' and removed ones are left out", () => {
    expect(myAgents([JUNO, ANNAS, GONE, WREN, KESTREL], "u-me").map((a) => a.id)).toEqual([
      "di-k",
      "di-w",
      "di-j",
    ]);
    expect(myAgents([KESTREL], null)).toEqual([]);
  });

  it("defaults to the agent bound most recently, skipping one that can't take a binding", () => {
    const mine = [KESTREL, WREN, JUNO];
    const keys = [
      key({ id: "a", diId: "di-k", createdAt: "2026-12-05T00:00:00Z" }),
      key({ id: "b", diId: "di-w", createdAt: "2026-12-07T00:00:00Z" }),
      key({ id: "c", diId: null, createdAt: "2026-12-09T00:00:00Z" }),
      key({ id: "d", diId: "di-a", createdBy: "u-anna", createdAt: "2026-12-10T00:00:00Z" }),
    ];
    expect(defaultActsAs(mine, keys, "u-me")).toBe("di-w");
    // The newest binding is to a paused agent: the one before it.
    const paused = [...keys, key({ id: "e", diId: "di-j", createdAt: "2026-12-11T00:00:00Z" })];
    expect(defaultActsAs(mine, paused, "u-me")).toBe("di-w");
    // Never bound: my first live agent; no agent that can be picked: Me.
    expect(defaultActsAs(mine, [], "u-me")).toBe("di-k");
    expect(defaultActsAs([JUNO], keys, "u-me")).toBe("me");
    expect(defaultActsAs([], keys, "u-me")).toBe("me");
  });

  it("binds only an agent of mine that can take it", () => {
    const mine = [KESTREL, WREN, JUNO];
    expect(boundDiId("di-w", mine)).toBe("di-w");
    expect(boundDiId("me", mine)).toBeNull();
    expect(boundDiId("di-j", mine)).toBeNull();
    expect(boundDiId("di-a", mine)).toBeNull();
  });

  it("names the preset, and the line reads role then preset", () => {
    expect(presetLabel(KESTREL.mandate)).toBe("Builder");
    expect(presetLabel(WREN.mandate)).toBe("Assistant");
    expect(presetLabel({ ...BUILDER, chat: "act" } as DelegatedIdentity["mandate"])).toBe("Custom");
    expect(agentLine(KESTREL)).toBe("Pricing pages · Builder");
    expect(agentLine(WREN)).toBe("Assistant");
    expect(agentLine(JUNO)).toBe("Paused · Builder");
  });
});

describe("Me or any agent: the picker", () => {
  it("lists Me first, then each agent with its face and line; a paused one is disabled", async () => {
    const onChange = rs.fn();
    const user = userEvent.setup();
    render(
      <ActsAsField
        agents={[KESTREL, WREN, JUNO]}
        me={{ id: "u-me", name: "Mike Grochowski" }}
        meLine="Changes show as you"
        value="di-w"
        onChange={onChange}
      />,
    );
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.getAttribute("aria-label"))).toEqual([
      "Me",
      "Kestrel",
      "Wren",
      "Juno",
    ]);
    expect(screen.getByRole("radiogroup", { name: "Acts as" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Wren" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Pricing pages · Builder")).toBeTruthy();
    expect(screen.getByText("Changes show as you")).toBeTruthy();
    // Each agent wears its face.
    expect(
      screen.getByRole("radio", { name: "Kestrel" }).querySelector("[data-face]"),
    ).toBeTruthy();
    const juno = screen.getByRole("radio", { name: "Juno" });
    expect(juno.hasAttribute("disabled")).toBe(true);
    await user.click(juno);
    expect(onChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("radio", { name: "Kestrel" }));
    expect(onChange).toHaveBeenLastCalledWith("di-k");
    await user.click(screen.getByRole("radio", { name: "Me" }));
    expect(onChange).toHaveBeenLastCalledWith("me");
  });

  it("draws nothing when no agent of mine can take a binding", () => {
    const { container } = render(
      <ActsAsField agents={[JUNO]} me={null} value="me" onChange={() => {}} />,
    );
    expect(container.innerHTML).toBe("");
  });
});

describe("Me or any agent: the New API key dialog", () => {
  beforeEach(() => {
    mocks.anw.listDis.mockResolvedValue([KESTREL, WREN, JUNO, ANNAS]);
    mocks.workspace.createApiKey.mockResolvedValue({
      ...key({ diId: "di-k" }),
      secret: "moduo_sk_s",
    });
  });

  it("defaults to the last bound agent, and the create sends the picked one's id", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([
      key({ id: "old", name: "Old", diId: "di-k", createdAt: "2026-12-05T00:00:00Z" }),
      key({ id: "new", name: "New", diId: "di-w", createdAt: "2026-12-08T00:00:00Z" }),
    ]);
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <ApiKeysSection />
      </TooltipProvider>,
    );
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "Wren" }).getAttribute("aria-checked")).toBe("true"),
    );
    expect(screen.queryByRole("radio", { name: "Atlas" })).toBeNull();
    expect(screen.getByRole("radio", { name: "Juno" }).hasAttribute("disabled")).toBe(true);
    await user.click(screen.getByRole("radio", { name: "Kestrel" }));
    await user.type(screen.getByLabelText("Name"), "Nightly");
    await user.click(screen.getByRole("button", { name: "Create key" }));
    await waitFor(() => expect(mocks.workspace.createApiKey).toHaveBeenCalledTimes(1));
    expect(mocks.workspace.createApiKey.mock.calls[0][0].diId).toBe("di-k");
  });
});
