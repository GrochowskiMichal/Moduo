// AO-12 · AC21 (K6): owners and admins set Allowed, View only or Off; the list
// shows each connection with who connected it, its level and Remove.
import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { TooltipProvider } from "../../../components/ui/tooltip";
import type { WorkspaceAgentConnection } from "../../../lib/runtime";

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
  const workspace = { setApiKeyScopes: rs.fn() };
  return {
    agentAccess,
    workspace,
    auth: { runtime: { agentAccess, workspace }, userId: "u-tom" },
    ws: {
      current: {
        selectedWorkspace: { id: "w1", name: "Becker Studio", role: "owner" as string },
        myPerms: [] as string[],
        can: (_key: string): boolean => true,
      },
    },
    toast: { success: rs.fn(), error: rs.fn() },
  };
});

rs.mock("../../../providers/auth-provider", () => ({ useAuth: () => mocks.auth }));
rs.mock("../../../providers/workspace-provider", () => ({ useWorkspace: () => mocks.ws.current }));
rs.mock("sonner", () => ({ toast: mocks.toast }));

import { AgentsSection } from "./agents-section";

const ALL = (level: string) => ({
  tasks: level,
  notes: level,
  calendar: level,
  email: level,
  contacts: level,
  chat: level,
  links: level,
});

function conn(keyId: string, by: [string, string], scopes: Record<string, string>) {
  return {
    keyId,
    connectionId: `c-${keyId}`,
    name: "Claude",
    clientDomain: "claude.ai",
    clientScheme: "https",
    connectedBy: { id: by[0], name: by[1] },
    scopes,
    effective: scopes,
    createdAt: "2026-12-01T10:00:00Z",
    lastUsedAt: null,
    expiresAt: null,
  } satisfies WorkspaceAgentConnection;
}

const TOM = conn("k-tom", ["u-tom", "Tom Becker"], ALL("edit"));
const ANNA = conn("k-anna", ["u-anna", "Anna Kowal"], ALL("view"));

async function renderIt() {
  render(
    <TooltipProvider>
      <AgentsSection />
    </TooltipProvider>,
  );
  await screen.findByRole("list", { name: "Connected now" });
}

const openMenu = (el: HTMLElement) =>
  fireEvent.pointerDown(el, { button: 0, pointerType: "mouse" });
const settle = () => act(async () => new Promise((r) => setTimeout(r, 0)));
const tile = (name: string) => screen.getByRole("radio", { name: new RegExp(`^${name}`) });

beforeEach(() => {
  rs.clearAllMocks();
  mocks.ws.current = {
    selectedWorkspace: { id: "w1", name: "Becker Studio", role: "owner" },
    myPerms: [],
    can: () => true,
  };
  // The fake server keeps what was set, as the workspace row does.
  let stored = "allowed";
  mocks.agentAccess.workspacePolicies.mockImplementation(async () => ({ w1: stored }));
  mocks.agentAccess.workspaceConnections.mockResolvedValue([TOM, ANNA]);
  mocks.agentAccess.setWorkspacePolicy.mockImplementation(async (_ws: string, p: string) => {
    stored = p;
    return p;
  });
});
afterEach(cleanup);

describe("owner controls", () => {
  it("shows K6: the lead, three tiles with Allowed picked, the list and the note", async () => {
    await renderIt();
    expect(screen.getByRole("heading", { name: "Agents" })).toBeTruthy();
    expect(screen.getByText("Apps like Claude that people connect to Becker Studio.")).toBeTruthy();
    expect(tile("Allowed").getAttribute("aria-checked")).toBe("true");
    expect(tile("View only").getAttribute("aria-checked")).toBe("false");
    expect(tile("Off").getAttribute("aria-checked")).toBe("false");
    const list = screen.getByRole("list", { name: "Connected now" });
    expect(within(list).getByText("Connected by Tom Becker")).toBeTruthy();
    expect(within(list).getByText("Connected by Anna Kowal")).toBeTruthy();
    expect(
      within(list).getByRole("button", {
        name: "Claude's level, connected by Anna Kowal: Can view",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Turning agents off pauses every connection here. They come back when you allow agents again.",
      ),
    ).toBeTruthy();
  });

  it("the tiles change the policy, and the list is read again", async () => {
    await renderIt();
    fireEvent.click(tile("Off"));
    await waitFor(() =>
      expect(mocks.agentAccess.setWorkspacePolicy).toHaveBeenCalledWith("w1", "off"),
    );
    await waitFor(() => expect(tile("Off").getAttribute("aria-checked")).toBe("true"));
    expect(mocks.toast.success).toHaveBeenCalledWith(
      "Agents are off here. Every connection is paused.",
    );
    await waitFor(() => expect(mocks.agentAccess.workspaceConnections).toHaveBeenCalledTimes(2));

    fireEvent.click(tile("Allowed"));
    await waitFor(() =>
      expect(mocks.agentAccess.setWorkspacePolicy).toHaveBeenLastCalledWith("w1", "allowed"),
    );
  });

  it("a refused change goes back to what was set", async () => {
    mocks.agentAccess.setWorkspacePolicy.mockRejectedValue(
      new Error("Only owners and admins can change agents in this workspace."),
    );
    await renderIt();
    fireEvent.click(tile("View only"));
    await waitFor(() =>
      expect(mocks.toast.error).toHaveBeenCalledWith(
        "Only owners and admins can change agents in this workspace.",
      ),
    );
    expect(tile("Allowed").getAttribute("aria-checked")).toBe("true");
  });

  it("Remove revokes one connection from this workspace, after asking", async () => {
    mocks.agentAccess.removeWorkspaceConnection.mockResolvedValue({ remaining: 1 });
    await renderIt();
    fireEvent.click(screen.getByRole("button", { name: "Remove Claude, connected by Anna Kowal" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Remove Claude from Becker Studio?")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(mocks.agentAccess.removeWorkspaceConnection).toHaveBeenCalledWith("w1", "k-anna"),
    );
    await waitFor(() => expect(screen.queryByText("Connected by Anna Kowal")).toBeNull());
    expect(screen.getByText("Connected by Tom Becker")).toBeTruthy();
  });

  it("an owner lowers someone's connection but can't raise it", async () => {
    mocks.workspace.setApiKeyScopes.mockResolvedValue(ALL("view"));
    await renderIt();
    // Anna's is at Can view: Can edit would raise it, which only she can do.
    openMenu(
      screen.getByRole("button", { name: "Claude's level, connected by Anna Kowal: Can view" }),
    );
    const edit = await screen.findByRole("menuitemradio", { name: "Can edit" });
    expect(edit.getAttribute("aria-disabled")).toBe("true");
    fireEvent.keyDown(edit, { key: "Escape" });
    await settle();

    // Tom's own is at Can edit: lower it to Can view.
    openMenu(
      screen.getByRole("button", { name: "Claude's level, connected by Tom Becker: Can edit" }),
    );
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Can view" }));
    await waitFor(() =>
      expect(mocks.workspace.setApiKeyScopes).toHaveBeenCalledWith("k-tom", ALL("view")),
    );
  });

  it("lowers someone else's Edit connection to Can view", async () => {
    mocks.agentAccess.workspaceConnections.mockResolvedValue([
      TOM,
      conn("k-anna", ["u-anna", "Anna Kowal"], ALL("edit")),
    ]);
    mocks.workspace.setApiKeyScopes.mockResolvedValue(ALL("view"));
    await renderIt();
    openMenu(
      screen.getByRole("button", { name: "Claude's level, connected by Anna Kowal: Can edit" }),
    );
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Can view" }));
    await waitFor(() =>
      expect(mocks.workspace.setApiKeyScopes).toHaveBeenCalledWith("k-anna", ALL("view")),
    );
    // What it can do now is read again from the server.
    await waitFor(() => expect(mocks.agentAccess.workspaceConnections).toHaveBeenCalledTimes(2));
  });

  it("under Off, Can edit is closed even on my own connection, so nothing is wiped", async () => {
    mocks.agentAccess.workspacePolicies.mockResolvedValue({ w1: "off" });
    mocks.agentAccess.workspaceConnections.mockResolvedValue([
      { ...conn("k-tom", ["u-tom", "Tom Becker"], ALL("view")), effective: ALL("none") },
    ]);
    await renderIt();
    // Paused: it shows what it can do now.
    const level = screen.getByRole("button", {
      name: "Claude's level, connected by Tom Becker: No access",
    });
    openMenu(level);
    const edit = await screen.findByRole("menuitemradio", { name: "Can edit" });
    expect(edit.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(edit);
    await settle();
    expect(mocks.workspace.setApiKeyScopes).not.toHaveBeenCalled();
  });

  it("under View only an owner still lowers someone's stored Edit", async () => {
    mocks.agentAccess.workspacePolicies.mockResolvedValue({ w1: "view_only" });
    mocks.agentAccess.workspaceConnections.mockResolvedValue([
      { ...conn("k-anna", ["u-anna", "Anna Kowal"], ALL("edit")), effective: ALL("view") },
    ]);
    mocks.workspace.setApiKeyScopes.mockResolvedValue(ALL("view"));
    await renderIt();
    // It reads what it can do now, and lowers what it holds.
    openMenu(
      screen.getByRole("button", { name: "Claude's level, connected by Anna Kowal: Can view" }),
    );
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "Can view" }));
    await waitFor(() =>
      expect(mocks.workspace.setApiKeyScopes).toHaveBeenCalledWith("k-anna", ALL("view")),
    );
  });

  it("removing my own connection goes through my connection, so a last one drops the sign-in", async () => {
    mocks.agentAccess.myConnections.mockResolvedValue([
      { connectionId: "c-k-tom", clientId: "app-1", workspaces: [] },
    ]);
    mocks.agentAccess.removeConnectionWorkspace.mockResolvedValue({ remaining: 0 });
    await renderIt();
    fireEvent.click(screen.getByRole("button", { name: "Remove Claude, connected by Tom Becker" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(mocks.agentAccess.removeConnectionWorkspace).toHaveBeenCalledWith({
        connectionId: "c-k-tom",
        workspaceId: "w1",
        clientId: "app-1",
      }),
    );
    expect(mocks.agentAccess.removeWorkspaceConnection).not.toHaveBeenCalled();
  });

  it("on a server without agent settings, the tiles stay closed and it says so", async () => {
    mocks.agentAccess.workspaceConnections.mockResolvedValue(null);
    render(<AgentsSection />);
    expect(await screen.findByText(/isn't available on this server yet/)).toBeTruthy();
    expect((tile("Off") as HTMLButtonElement).disabled).toBe(true);
  });

  it("admins see it; editors don't, and nothing is read for them", async () => {
    mocks.ws.current = {
      ...mocks.ws.current,
      selectedWorkspace: { id: "w1", name: "B", role: "admin" },
    };
    const { unmount } = render(<AgentsSection />);
    expect(await screen.findByRole("heading", { name: "Agents" })).toBeTruthy();
    unmount();
    rs.clearAllMocks();
    mocks.ws.current = {
      ...mocks.ws.current,
      selectedWorkspace: { id: "w1", name: "B", role: "editor" },
    };
    const { container } = render(<AgentsSection />);
    await settle();
    expect(container.innerHTML).toBe("");
    expect(mocks.agentAccess.workspaceConnections).not.toHaveBeenCalled();
  });

  it("with no agents connected, says so", async () => {
    mocks.agentAccess.workspaceConnections.mockResolvedValue([]);
    render(<AgentsSection />);
    expect(await screen.findByText("No agents are connected here yet.")).toBeTruthy();
  });
});
