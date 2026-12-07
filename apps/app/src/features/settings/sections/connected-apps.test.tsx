// AO-12 · AC24: Settings → Connected apps lists my connections by workspace;
// I add one of my workspaces to a connection (asked its level), change a
// level, take one workspace off, or disconnect the app everywhere.
import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { TooltipProvider } from "../../../components/ui/tooltip";
import type { MyConnection } from "../../../lib/runtime";

const mocks = rs.hoisted(() => {
  const agentAccess = {
    myConnections: rs.fn(),
    setConnectionWorkspace: rs.fn(),
    removeConnectionWorkspace: rs.fn(),
    disconnect: rs.fn(),
    workspacePolicies: rs.fn(),
    setWorkspacePolicy: rs.fn(),
    workspaceConnections: rs.fn(),
    removeWorkspaceConnection: rs.fn(),
  };
  const workspace = { setApiKeyPrivateChat: rs.fn() };
  const ws = (id: string, name: string, role: string, perms: string[] = []) => ({
    id,
    name,
    icon: null,
    logoUrl: null,
    taskKey: null,
    role,
    permissions: {},
    perms,
    roleId: null,
    isDeleted: false,
    createdAt: "",
    updatedAt: "",
  });
  return {
    agentAccess,
    workspace,
    auth: { runtime: { agentAccess, workspace }, userId: "u-tom" },
    wsValue: {
      workspaces: [
        ws("w-tom", "Tom's workspace", "owner"),
        ws("w-becker", "Becker Studio", "owner"),
        ws("w-north", "Northwind Studio", "editor", ["ws.api_keys", "tasks.edit", "notes.view"]),
        ws("w-acme", "Acme Client Hub", "owner"),
        ws("w-guest", "Guest Room", "viewer", ["tasks.view"]),
      ],
    },
    toast: { success: rs.fn(), error: rs.fn() },
  };
});

rs.mock("../../../providers/auth-provider", () => ({ useAuth: () => mocks.auth }));
rs.mock("../../../providers/workspace-provider", () => ({ useWorkspace: () => mocks.wsValue }));
rs.mock("sonner", () => ({ toast: mocks.toast }));

import { ConnectedApps } from "./connected-apps";

const ALL = (level: string) => ({
  tasks: level,
  notes: level,
  calendar: level,
  email: level,
  contacts: level,
  chat: level,
  links: level,
});

function claude(workspaces: Array<[string, string, Record<string, string>]>): MyConnection {
  return {
    connectionId: "c1",
    name: "Claude",
    clientId: "app-1",
    clientDomain: "claude.ai",
    clientScheme: "https",
    expiresAt: null,
    includePrivateChat: false,
    createdAt: "2026-12-01T10:00:00Z",
    lastUsedAt: null,
    workspaces: workspaces.map(([workspaceId, workspaceName, scopes], i) => ({
      keyId: `k${i}`,
      workspaceId,
      workspaceName,
      scopes,
      diId: null,
      createdAt: "2026-12-01T10:00:00Z",
      lastUsedAt: null,
    })),
  };
}

async function renderIt() {
  render(
    <TooltipProvider>
      <ConnectedApps />
    </TooltipProvider>,
  );
  await screen.findByRole("listitem", { name: "Claude" });
}

const openMenu = (el: HTMLElement) =>
  fireEvent.pointerDown(el, { button: 0, pointerType: "mouse" });
const settle = () => act(async () => new Promise((r) => setTimeout(r, 0)));

beforeEach(() => {
  rs.clearAllMocks();
  mocks.agentAccess.workspacePolicies.mockResolvedValue({
    "w-tom": "allowed",
    "w-becker": "allowed",
    "w-north": "view_only",
    "w-acme": "off",
  });
  mocks.agentAccess.setConnectionWorkspace.mockResolvedValue({
    keyId: "k9",
    workspaceId: "w-becker",
    scopes: {},
    added: true,
  });
});
afterEach(cleanup);

describe("add a workspace", () => {
  it("lists the connection by workspace, each with its level", async () => {
    mocks.agentAccess.myConnections.mockResolvedValue([
      claude([
        ["w-tom", "Tom's workspace", ALL("edit")],
        ["w-north", "Northwind Studio", { ...ALL("none"), tasks: "view" }],
      ]),
    ]);
    await renderIt();
    const list = screen.getByRole("list", { name: "Workspaces Claude can use" });
    expect(
      within(list).getByRole("button", { name: "Claude's level in Tom's workspace: Can edit" }),
    ).toBeTruthy();
    expect(
      within(list).getByRole("button", { name: "Claude's level in Northwind Studio: Can view" }),
    ).toBeTruthy();
    // K5's line under a workspace its owner limits.
    expect(within(list).getByText("The owner allows View only")).toBeTruthy();
  });

  it("adding a workspace to Claude's connection asks for its level and calls the update", async () => {
    mocks.agentAccess.myConnections.mockResolvedValue([
      claude([["w-tom", "Tom's workspace", ALL("edit")]]),
    ]);
    await renderIt();
    openMenu(screen.getByRole("button", { name: "Add a workspace" }));
    const menu = await screen.findByRole("menu");
    // Acme's owner has turned agents off: listed, not pickable, with K5's words.
    const acme = within(menu).getByRole("menuitem", { name: /Acme Client Hub/ });
    expect(acme.getAttribute("aria-disabled")).toBe("true");
    expect(within(acme).getByText("The owner has turned agents off")).toBeTruthy();
    fireEvent.click(within(menu).getByRole("menuitem", { name: /Becker Studio/ }));
    await settle();

    // The new row asks its level, Can edit by default (37a); pick Can view.
    const level = screen.getByRole("button", { name: "Claude's level in Becker Studio: Can edit" });
    openMenu(level);
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Can view" }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(mocks.agentAccess.setConnectionWorkspace).toHaveBeenCalledTimes(1));
    expect(mocks.agentAccess.setConnectionWorkspace.mock.calls[0][0]).toEqual({
      connectionId: "c1",
      workspaceId: "w-becker",
      scopes: ALL("view"),
    });
    await waitFor(() => expect(mocks.agentAccess.myConnections).toHaveBeenCalledTimes(2));
    expect(mocks.toast.success).toHaveBeenCalledWith("Claude can use Becker Studio now.");
  });

  it("a View only workspace is added at Can view, its level capped by the owner", async () => {
    mocks.agentAccess.myConnections.mockResolvedValue([
      claude([["w-tom", "Tom's workspace", ALL("edit")]]),
    ]);
    await renderIt();
    openMenu(screen.getByRole("button", { name: "Add a workspace" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Northwind Studio/ }));
    await settle();
    const level = screen.getByRole("button", {
      name: "Claude's level in Northwind Studio: Can view",
    });
    openMenu(level);
    const edit = await screen.findByRole("menuitemradio", { name: "Can edit" });
    expect(edit.getAttribute("aria-disabled")).toBe("true");
    fireEvent.keyDown(edit, { key: "Escape" });
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(mocks.agentAccess.setConnectionWorkspace).toHaveBeenCalledTimes(1));
    // Within the member's own access there: Tasks and Notes at View, the rest none.
    expect(mocks.agentAccess.setConnectionWorkspace.mock.calls[0][0].scopes).toEqual({
      ...ALL("none"),
      tasks: "view",
      notes: "view",
      email: "view",
      links: "view",
    });
  });

  it("changing a level sends the whole map for that workspace only", async () => {
    mocks.agentAccess.myConnections.mockResolvedValue([
      claude([
        ["w-tom", "Tom's workspace", ALL("edit")],
        ["w-becker", "Becker Studio", ALL("edit")],
      ]),
    ]);
    await renderIt();
    openMenu(screen.getByRole("button", { name: "Claude's level in Becker Studio: Can edit" }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Can view" }));
    await waitFor(() => expect(mocks.agentAccess.setConnectionWorkspace).toHaveBeenCalledTimes(1));
    expect(mocks.agentAccess.setConnectionWorkspace.mock.calls[0][0]).toEqual({
      connectionId: "c1",
      workspaceId: "w-becker",
      scopes: ALL("view"),
    });
  });

  it("removing one drops only that workspace", async () => {
    mocks.agentAccess.myConnections.mockResolvedValue([
      claude([
        ["w-tom", "Tom's workspace", ALL("edit")],
        ["w-becker", "Becker Studio", ALL("edit")],
      ]),
    ]);
    mocks.agentAccess.removeConnectionWorkspace.mockResolvedValue({ remaining: 1 });
    await renderIt();
    fireEvent.click(screen.getByRole("button", { name: "Remove Becker Studio from Claude" }));
    await waitFor(() =>
      expect(mocks.agentAccess.removeConnectionWorkspace).toHaveBeenCalledWith({
        connectionId: "c1",
        workspaceId: "w-becker",
        clientId: "app-1",
      }),
    );
    expect(mocks.agentAccess.disconnect).not.toHaveBeenCalled();
    expect(mocks.toast.success).toHaveBeenCalledWith("Claude can't use Becker Studio now.");
  });

  it("removing the last workspace asks first, then disconnects everywhere", async () => {
    mocks.agentAccess.myConnections.mockResolvedValue([
      claude([["w-tom", "Tom's workspace", ALL("edit")]]),
    ]);
    mocks.agentAccess.disconnect.mockResolvedValue(1);
    await renderIt();
    fireEvent.click(screen.getByRole("button", { name: "Remove Tom's workspace from Claude" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Disconnect Claude?")).toBeTruthy();
    expect(
      within(dialog).getByText(
        "It loses access to every workspace at once. You can connect it again from the app.",
      ),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));
    await waitFor(() =>
      expect(mocks.agentAccess.disconnect).toHaveBeenCalledWith({
        connectionId: "c1",
        clientId: "app-1",
      }),
    );
    expect(mocks.agentAccess.removeConnectionWorkspace).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("listitem", { name: "Claude" })).toBeNull());
  });

  it("an expired connection offers no add and no level change", async () => {
    mocks.agentAccess.myConnections.mockResolvedValue([
      { ...claude([["w-tom", "Tom's workspace", ALL("edit")]]), expiresAt: "2026-01-01T00:00:00Z" },
    ]);
    await renderIt();
    expect(screen.queryByRole("button", { name: "Add a workspace" })).toBeNull();
    const level = screen.getByRole("button", {
      name: "Claude's level in Tom's workspace: Can edit",
    }) as HTMLButtonElement;
    expect(level.disabled).toBe(true);
    expect(screen.getByText(/Connect it again from the app/)).toBeTruthy();
  });

  it("Custom under View only keeps the Edit levels it holds for when agents are allowed", async () => {
    mocks.agentAccess.workspacePolicies.mockResolvedValue({ "w-becker": "view_only" });
    mocks.agentAccess.myConnections.mockResolvedValue([
      claude([
        ["w-tom", "Tom's workspace", ALL("edit")],
        ["w-becker", "Becker Studio", ALL("edit")],
      ]),
    ]);
    await renderIt();
    openMenu(screen.getByRole("button", { name: "Claude's level in Becker Studio: Can view" }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Custom" }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocks.agentAccess.setConnectionWorkspace).toHaveBeenCalledTimes(1));
    expect(mocks.agentAccess.setConnectionWorkspace.mock.calls[0][0].scopes).toEqual(ALL("edit"));
  });

  it("private channels switch only where I manage keys", async () => {
    mocks.agentAccess.myConnections.mockResolvedValue([
      claude([["w-guest", "Guest Room", { ...ALL("none"), chat: "view" }]]),
    ]);
    await renderIt();
    const toggle = screen.getByRole("switch", { name: "Include private channels I'm in" });
    expect((toggle as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Your role doesn't include API keys here")).toBeTruthy();
  });

  it("reads again when the key list below says a connection changed", async () => {
    mocks.agentAccess.myConnections.mockResolvedValue([
      claude([["w-tom", "Tom's workspace", ALL("edit")]]),
    ]);
    const onChanged = rs.fn();
    const view = render(
      <TooltipProvider>
        <ConnectedApps refreshToken={0} onChanged={onChanged} />
      </TooltipProvider>,
    );
    await screen.findByRole("listitem", { name: "Claude" });
    view.rerender(
      <TooltipProvider>
        <ConnectedApps refreshToken={1} onChanged={onChanged} />
      </TooltipProvider>,
    );
    await waitFor(() => expect(mocks.agentAccess.myConnections).toHaveBeenCalledTimes(2));
    // And it tells the list after a change of its own.
    openMenu(screen.getByRole("button", { name: "Claude's level in Tom's workspace: Can edit" }));
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Can view" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
  });

  it("says so on a server without connections by workspace", async () => {
    mocks.agentAccess.myConnections.mockResolvedValue(null);
    render(<ConnectedApps />);
    expect(await screen.findByText(/aren't available on this server yet/)).toBeTruthy();
  });
});
