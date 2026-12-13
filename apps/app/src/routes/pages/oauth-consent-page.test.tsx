// The consent screen (AO-11, specs/auth-onboarding.md K1–K5, AC18–AC20; MCPO-4
// and MCPO-5 before it): the workspaces the app may use, each at its level,
// owners' limits, one Allow that sends one connection's workspaces and only
// then follows the held redirect, the duplicate-connection lines, where the
// sign-in returns, and the D.I. binding (ANW-3).
import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { OAuthConsentRequest } from "../../lib/runtime";

const mocks = rs.hoisted(() => {
  const workspace = {
    readOAuthRequest: rs.fn(),
    list: rs.fn(),
    connectOAuthApp: rs.fn(),
    approveOAuthRequest: rs.fn(),
    denyOAuthRequest: rs.fn(),
  };
  const chat = { isEnabled: rs.fn(() => Promise.resolve(true)) };
  return {
    workspace,
    auth: {
      runtime: { workspace, chat } as Record<string, unknown>,
      userId: "u-me",
      userEmail: "me@example.com",
      isSignedIn: true,
      loading: false,
      signOut: rs.fn(() => Promise.resolve()),
    },
    navigate: rs.fn(),
    goTo: rs.fn(),
  };
});

rs.mock("../../providers/auth-provider", () => ({ useAuth: () => mocks.auth }));
rs.mock("@tanstack/react-router", () => ({
  useNavigate: () => mocks.navigate,
  useSearch: () => ({ authorization_id: "auth-1" }),
}));
rs.mock("sonner", () => ({ toast: { success: rs.fn(), error: rs.fn() } }));
rs.mock("../../features/settings/consent/go-to", () => ({ goTo: mocks.goTo }));

import { OAuthConsentPage } from "./oauth-consent-page";

const HELD = "https://claude.ai/api/mcp/auth_callback?code=abc&state=xyz";

const request = (
  others: OAuthConsentRequest["others"] = [],
  over: Partial<OAuthConsentRequest> = {},
): OAuthConsentRequest => ({
  authorizationId: "auth-1",
  clientId: "client-new",
  appName: "Claude",
  clientDomain: "claude.ai",
  clientScheme: "https",
  redirectUri: "https://claude.ai/api/mcp/auth_callback",
  connection: null,
  fullWorkspaceIds: [],
  others,
  heldRedirect: HELD,
  ...over,
});

const other = (over: Partial<OAuthConsentRequest["others"][number]>) => ({
  id: "conn-stale",
  connectionId: "c-stale",
  workspaceId: "w1",
  workspaceIds: ["w1"],
  workspaces: [{ workspaceId: "w1", scopes: { tasks: "view" }, diId: null }],
  name: "Claude",
  createdAt: "2026-10-21T09:00:00.000Z",
  lastUsedAt: "2026-10-22T10:00:00.000Z",
  recentlyUsed: false,
  ...over,
});
const stale = other({});
const live = other({
  id: "conn-live",
  connectionId: "c-live",
  createdAt: "2026-10-23T09:00:00.000Z",
  lastUsedAt: "2026-10-23T09:59:00.000Z",
  recentlyUsed: true,
});

/** Workspaces I own, each with the owner's agent policy. */
const owned = (...rows: Array<[string, string, string?]>) =>
  rows.map(([id, name, policy]) => ({
    id,
    name,
    owner_id: "u-me",
    workspace_members: [],
    ...(policy ? { agent_policy: policy } : {}),
  }));

const granted = {
  connectionId: "conn-1",
  created: true,
  workspaces: [],
  removed: [],
  replaced: [],
};

const sent = () => mocks.workspace.connectOAuthApp.mock.calls[0][0];

beforeEach(() => {
  mocks.workspace.list.mockResolvedValue(owned(["w1", "Studio"]));
  mocks.workspace.connectOAuthApp.mockResolvedValue(granted);
  mocks.workspace.readOAuthRequest.mockResolvedValue(request());
});

afterEach(() => {
  cleanup();
  rs.clearAllMocks();
  rs.restoreAllMocks();
  window.localStorage.clear();
});

const allow = () => screen.findByRole("button", { name: "Allow" });
const workspaceBox = (name: string) => screen.findByRole("checkbox", { name });

describe("multi-workspace choices (AC18)", () => {
  beforeEach(() => {
    mocks.workspace.list.mockResolvedValue(
      owned(["w1", "Becker Studio"], ["w2", "Tom's workspace"], ["w3", "Northwind Studio"]),
    );
    // The workspace the person came from.
    window.localStorage.setItem("moduo:selected-workspace:u-me", "w2");
  });

  it("opens on K1: the app's context card, Pick workspaces, only the origin ticked at Can edit", async () => {
    render(<OAuthConsentPage />);
    expect(await screen.findByText("Claude wants to connect to your Moduo")).toBeTruthy();
    expect(screen.getByText("Asked from claude.ai")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Choose what Claude can use" })).toBeTruthy();
    expect(screen.getByText("me@example.com")).toBeTruthy();
    expect(
      screen.getByRole("radio", { name: "Pick workspaces" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect((await workspaceBox("Tom's workspace")).getAttribute("aria-checked")).toBe("true");
    expect((await workspaceBox("Becker Studio")).getAttribute("aria-checked")).toBe("false");
    expect((await workspaceBox("Northwind Studio")).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("combobox", { name: "Tom's workspace access" }).textContent).toBe(
      "Can edit",
    );
    expect(screen.getByRole("combobox", { name: "Becker Studio access" }).textContent).toBe(
      "No access",
    );
    expect(
      screen.getByText("Remove access any time in Settings, under Connected apps."),
    ).toBeTruthy();
  });

  it("All workspaces covers today's workspaces, says so, and sends exactly those (38b)", async () => {
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    await user.click(await screen.findByRole("radio", { name: "All workspaces" }));
    expect(
      screen.getByText(
        "Covers Becker Studio, Tom's workspace and Northwind Studio. Workspaces you join later aren't included; add them in Settings.",
      ),
    ).toBeTruthy();
    await user.click(await allow());
    await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
    expect(sent().workspaces.map((w: { workspaceId: string }) => w.workspaceId)).toEqual([
      "w1",
      "w2",
      "w3",
    ]);
    expect(sent().workspaces[0].scopes.tasks).toBe("edit");
  });

  it("ticks another workspace and sends both in one Allow", async () => {
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    await user.click(await workspaceBox("Becker Studio"));
    await user.click(await allow());
    await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
    expect(sent().workspaces.map((w: { workspaceId: string }) => w.workspaceId)).toEqual([
      "w1",
      "w2",
    ]);
  });

  it("starts a reconnect from every workspace the connection reaches, at its levels", async () => {
    mocks.workspace.readOAuthRequest.mockResolvedValue(
      request([], {
        connection: {
          id: "row-1",
          connectionId: "conn-1",
          workspaceId: "w1",
          name: "Claude",
          scopes: { tasks: "edit" },
          expiresAt: null,
          includePrivateChat: false,
          workspaces: [
            { workspaceId: "w1", scopes: { tasks: "view", notes: "edit" }, diId: null },
            { workspaceId: "w3", scopes: { tasks: "view" }, diId: null },
          ],
        },
      }),
    );
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    expect((await workspaceBox("Becker Studio")).getAttribute("aria-checked")).toBe("true");
    expect((await workspaceBox("Northwind Studio")).getAttribute("aria-checked")).toBe("true");
    expect((await workspaceBox("Tom's workspace")).getAttribute("aria-checked")).toBe("false");
    // Custom opens the modules under the row (K2).
    expect(screen.getAllByRole("group", { name: /modules$/ })).toHaveLength(2);
    await user.click(await allow());
    await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
    expect(sent().workspaces).toEqual([
      expect.objectContaining({
        workspaceId: "w1",
        scopes: expect.objectContaining({ tasks: "view", notes: "edit" }),
      }),
      expect.objectContaining({
        workspaceId: "w3",
        scopes: expect.objectContaining({ tasks: "view", notes: "none" }),
      }),
    ]);
    // A connection that never expired starts at Never.
    expect(sent().expiresInDays).toBeNull();
  });
});

describe("owners' limits (AC19, K5)", () => {
  beforeEach(() => {
    mocks.workspace.list.mockResolvedValue(
      owned(
        ["w1", "Becker Studio"],
        ["w3", "Northwind Studio", "view_only"],
        ["w4", "Acme Client Hub", "off"],
      ),
    );
  });

  it("View only fixes Can view, Off can't be ticked, each with its line", async () => {
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    const north = await workspaceBox("Northwind Studio");
    const acme = await workspaceBox("Acme Client Hub");
    expect(screen.getByText("The owner allows View only")).toBeTruthy();
    expect(screen.getByText("The owner has turned agents off")).toBeTruthy();
    expect(acme.hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("combobox", { name: "Northwind Studio access" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Acme Client Hub access" })).toBeNull();
    const row = north.closest("li");
    expect(row && within(row).getByText("Can view")).toBeTruthy();
    await user.click(north);
    await user.click(await allow());
    await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
    const [, viewOnly] = sent().workspaces;
    expect(viewOnly.workspaceId).toBe("w3");
    expect(Object.values(viewOnly.scopes).every((level) => level !== "edit")).toBe(true);
    expect(sent().workspaces).toHaveLength(2);
  });

  it("turns Allow off when no workspace allows agents", async () => {
    mocks.workspace.list.mockResolvedValue(owned(["w4", "Acme Client Hub", "off"]));
    render(<OAuthConsentPage />);
    expect((await allow()).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("No workspace here allows agents. Ask an owner.")).toBeTruthy();
  });

  it("keeps a returning app paused where agents are off: it restates that workspace", async () => {
    mocks.workspace.readOAuthRequest.mockResolvedValue(
      request([], {
        connection: {
          id: "row-1",
          connectionId: "conn-1",
          workspaceId: "w1",
          name: "Claude",
          scopes: { tasks: "edit" },
          expiresAt: "2027-01-01T00:00:00.000Z",
          includePrivateChat: false,
          workspaces: [
            { workspaceId: "w1", scopes: { tasks: "edit" }, diId: null },
            { workspaceId: "w4", scopes: { tasks: "edit", notes: "view" }, diId: null },
          ],
        },
      }),
    );
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    expect((await workspaceBox("Acme Client Hub")).getAttribute("aria-checked")).toBe("false");
    await user.click(await allow());
    await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
    expect(sent().workspaces.map((w: { workspaceId: string }) => w.workspaceId)).toEqual([
      "w1",
      "w4",
    ]);
    expect(sent().workspaces[1].scopes).toMatchObject({ tasks: "edit", notes: "view" });
    // K4 names only where it can work now.
    expect(
      await screen.findByText("It can use Becker Studio. You can close this window."),
    ).toBeTruthy();
  });

  it("reads a database without the policy column as Allowed", async () => {
    mocks.workspace.list.mockResolvedValue(owned(["w1", "Becker Studio"]));
    render(<OAuthConsentPage />);
    expect((await workspaceBox("Becker Studio")).hasAttribute("disabled")).toBe(false);
    expect(screen.getByText("Owner")).toBeTruthy();
  });
});

describe("one Allow, one connection; the redirect waits for it (AC20)", () => {
  it("sends one grant, then follows the held redirect, then shows K4", async () => {
    let resolve: (v: unknown) => void = () => {};
    mocks.workspace.connectOAuthApp.mockReturnValue(new Promise((r) => (resolve = r)));
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    await user.click(await allow());
    await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
    // Not yet: the grant hasn't answered.
    expect(mocks.goTo).not.toHaveBeenCalled();
    expect(sent()).toMatchObject({
      authorizationId: "auth-1",
      expiresInDays: 90,
      includePrivateChat: false,
      replaceIds: [],
    });
    resolve(granted);
    await waitFor(() => expect(mocks.goTo).toHaveBeenCalledWith(HELD));
    expect(mocks.workspace.approveOAuthRequest).not.toHaveBeenCalled();
    expect(await screen.findByRole("heading", { name: "Claude is connected" })).toBeTruthy();
    expect(screen.getByText("It can use Studio. You can close this window.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Manage in Settings" })).toBeTruthy();
  });

  it("approves on Auth's side only after the grant, for an app seen for the first time", async () => {
    mocks.workspace.readOAuthRequest.mockResolvedValue(request([], { heldRedirect: null }));
    mocks.workspace.approveOAuthRequest.mockResolvedValue("https://claude.ai/cb?code=new");
    const order: string[] = [];
    mocks.workspace.connectOAuthApp.mockImplementation(async () => {
      order.push("grant");
      return granted;
    });
    mocks.workspace.approveOAuthRequest.mockImplementation(async () => {
      order.push("approve");
      return "https://claude.ai/cb?code=new";
    });
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    await user.click(await allow());
    await waitFor(() => expect(mocks.goTo).toHaveBeenCalledWith("https://claude.ai/cb?code=new"));
    expect(order).toEqual(["grant", "approve"]);
  });

  it("never follows the redirect when the grant is refused, and names the workspace", async () => {
    mocks.workspace.connectOAuthApp.mockRejectedValue(
      Object.assign(new Error("The owner has turned agents off in Studio."), { code: "42501" }),
    );
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    await user.click(await allow());
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(
      "The owner has turned agents off in Studio.",
    );
    expect(mocks.goTo).not.toHaveBeenCalled();
    expect(mocks.workspace.approveOAuthRequest).not.toHaveBeenCalled();
  });

  it("Cancel tells the app no on the held address, and connects nothing", async () => {
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(mocks.goTo).toHaveBeenCalledTimes(1));
    const url = new URL(mocks.goTo.mock.calls[0][0]);
    expect(url.searchParams.get("error")).toBe("access_denied");
    expect(url.searchParams.get("code")).toBeNull();
    expect(mocks.workspace.connectOAuthApp).not.toHaveBeenCalled();
  });
});

describe("one workspace", () => {
  it("shows no All/Pick switch, only its row, ticked", async () => {
    render(<OAuthConsentPage />);
    expect((await workspaceBox("Studio")).getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByRole("radio", { name: "All workspaces" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "Pick workspaces" })).toBeNull();
  });
});

describe("More options (call 41b)", () => {
  it("keeps expiry and private channels behind a quiet line, at today's defaults", async () => {
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    const more = await screen.findByRole("button", { name: "More options" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("group", { name: "Expires after" })).toBeNull();
    await user.click(more);
    expect(screen.getByRole("radio", { name: "90 days" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    const privateChannels = screen.getByRole("switch", { name: "Include private channels I'm in" });
    expect(privateChannels.getAttribute("aria-checked")).toBe("false");
    await user.click(screen.getByRole("radio", { name: "30 days" }));
    await user.click(privateChannels);
    await user.click(await allow());
    await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
    expect(sent()).toMatchObject({ expiresInDays: 30, includePrivateChat: true });
  });
});

describe("another account (call 17b)", () => {
  it("offers no Change: it says to connect again from the app", async () => {
    render(<OAuthConsentPage />);
    expect(
      await screen.findByText(/To use another account, connect again from Claude\./),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
    expect(mocks.auth.signOut).not.toHaveBeenCalled();
  });
});

describe("replacing duplicate connections on the consent screen", () => {
  it("lists the other Claude connections, ticked unless used in the last two minutes", async () => {
    mocks.workspace.readOAuthRequest.mockResolvedValue(request([live, stale]));
    render(<OAuthConsentPage />);
    const boxes = await screen.findAllByRole("checkbox", {
      name: "Replace your other Claude connection",
    });
    expect(boxes).toHaveLength(2);
    expect(boxes[0].getAttribute("aria-checked")).toBe("false");
    expect(boxes[1].getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(/Last used a moment ago\./)).toBeTruthy();
    expect(screen.getAllByText(/^Connected .*In Studio\.$/)).toHaveLength(2);
  });

  it("sends what stays ticked with Allow", async () => {
    mocks.workspace.readOAuthRequest.mockResolvedValue(request([live, stale]));
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    const boxes = await screen.findAllByRole("checkbox", {
      name: "Replace your other Claude connection",
    });
    await user.click(boxes[0]);
    await user.click(await allow());
    await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
    expect(sent().replaceIds).toEqual(["conn-live", "conn-stale"]);
  });

  it("starts from the workspaces the replaced connection reaches, so a reconnect doesn't shrink", async () => {
    mocks.workspace.list.mockResolvedValue(
      owned(["w1", "Studio"], ["w2", "Elsewhere"], ["w3", "Paused", "off"]),
    );
    mocks.workspace.readOAuthRequest.mockResolvedValue(
      request([
        other({
          workspaceIds: ["w2", "w3"],
          workspaces: [
            { workspaceId: "w2", scopes: { tasks: "view" }, diId: null },
            { workspaceId: "w3", scopes: { tasks: "edit" }, diId: null },
          ],
        }),
      ]),
    );
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    expect((await workspaceBox("Elsewhere")).getAttribute("aria-checked")).toBe("true");
    expect((await workspaceBox("Studio")).getAttribute("aria-checked")).toBe("false");
    await user.click(await allow());
    await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
    expect(sent().workspaces.map((w: { workspaceId: string }) => w.workspaceId)).toEqual([
      "w2",
      "w3",
    ]);
    expect(sent().workspaces[1].scopes.tasks).toBe("edit");
  });

  it("keeps the replaced connection's expiry and private channels", async () => {
    mocks.workspace.readOAuthRequest.mockResolvedValue(
      request([other({ expiresAt: null, includePrivateChat: true })]),
    );
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    await user.click(await allow());
    await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
    expect(sent()).toMatchObject({ expiresInDays: null, replaceIds: ["conn-stale"] });
  });

  it("doesn't tick a replacement whose workspaces couldn't be read", async () => {
    mocks.workspace.readOAuthRequest.mockResolvedValue(request([other({ workspaces: [] })]));
    render(<OAuthConsentPage />);
    const box = await screen.findByRole("checkbox", {
      name: "Replace your other Claude connection",
    });
    expect(box.getAttribute("aria-checked")).toBe("false");
  });

  it("replaces nothing when everything is unticked, and shows nothing when there are no others", async () => {
    mocks.workspace.readOAuthRequest.mockResolvedValue(request([stale]));
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    await user.click(
      await screen.findByRole("checkbox", { name: "Replace your other Claude connection" }),
    );
    await user.click(await allow());
    await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
    expect(sent().replaceIds).toEqual([]);

    cleanup();
    mocks.workspace.readOAuthRequest.mockResolvedValue(request([]));
    render(<OAuthConsentPage />);
    await allow();
    expect(screen.queryByRole("checkbox", { name: /Replace/ })).toBeNull();
  });
});

describe("where the consent screen says the sign-in returns (MOD-576)", () => {
  it("shows Claude's own return as checked", async () => {
    render(<OAuthConsentPage />);
    await allow();
    expect(screen.getByText("Asked from claude.ai")).toBeTruthy();
    expect(screen.queryByText(/Moduo hasn't checked this app\./)).toBeNull();
  });

  it("never shows claude.ai for a redirect the browser sends elsewhere", async () => {
    mocks.workspace.readOAuthRequest.mockResolvedValue(
      request([], {
        // A server still on the old reading would answer claude.ai here.
        redirectUri: "https://x@claude.ai:@evil.com/cb",
        heldRedirect: null,
      }),
    );
    render(<OAuthConsentPage />);
    await allow();
    expect(screen.queryByText(/claude\.ai/)).toBeNull();
    expect(screen.getByText("Its website isn't known.")).toBeTruthy();
    expect(screen.getByText(/Moduo hasn't checked this app\./)).toBeTruthy();
  });
});

describe("binding the connection to my D.I. (ANW-3)", () => {
  const di = (over: Record<string, unknown> = {}) => ({
    id: "di-1",
    workspaceId: "w1",
    principalId: "u-me",
    name: "D.I. Mike",
    mandate: {},
    state: "active",
    requestsFromOthers: "ask",
    handsOff: false,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    revokedAt: null,
    ...over,
  });
  const anw = { isEnabled: rs.fn(), listDis: rs.fn() };
  const runtime = mocks.auth.runtime;

  beforeEach(() => {
    runtime.anw = anw;
    anw.isEnabled.mockResolvedValue(true);
    anw.listDis.mockResolvedValue([di()]);
  });
  afterEach(() => {
    delete runtime.anw;
  });

  it("binds the workspace's row to my D.I. by default", async () => {
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    const asDi = await screen.findByRole("radio", { name: "D.I. Mike" });
    expect(asDi.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: "Me" }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText(/What it changes shows as D\.I\. Mike\./)).toBeTruthy();
    await user.click(await allow());
    await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
    expect(sent().workspaces[0].diId).toBe("di-1");
    expect(anw.isEnabled).toHaveBeenCalledWith("w1");
  });

  it("keeps a paused workspace acting as my D.I. when Allow restates it", async () => {
    mocks.workspace.list.mockResolvedValue(owned(["w1", "Studio"], ["w4", "Paused", "off"]));
    mocks.workspace.readOAuthRequest.mockResolvedValue(
      request([], {
        connection: {
          id: "row-1",
          connectionId: "conn-1",
          workspaceId: "w1",
          name: "Claude",
          scopes: { tasks: "edit" },
          expiresAt: null,
          includePrivateChat: true,
          workspaces: [
            { workspaceId: "w1", scopes: { tasks: "edit" }, diId: "di-1" },
            { workspaceId: "w4", scopes: { tasks: "edit", chat: "view" }, diId: "di-1" },
          ],
        },
      }),
    );
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    await screen.findByRole("radio", { name: "D.I. Mike" });
    await waitFor(() => expect(anw.isEnabled).toHaveBeenCalledWith("w4"));
    await user.click(await allow());
    await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
    expect(sent().workspaces.map((w: { diId: string | null }) => w.diId)).toEqual(["di-1", "di-1"]);
    // Only the paused workspace reads Chat: its private-channels setting stays.
    expect(sent().includePrivateChat).toBe(true);
  });

  it("keeps Allow off until my D.I. is read, so an early click can't unbind", async () => {
    let answer: (dis: unknown[]) => void = () => {};
    anw.listDis.mockReturnValue(new Promise((r) => (answer = r)));
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    expect((await allow()).hasAttribute("disabled")).toBe(true);
    answer([di()]);
    await screen.findByRole("radio", { name: "D.I. Mike" });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Allow" }).hasAttribute("disabled")).toBe(false),
    );
    await user.click(screen.getByRole("button", { name: "Allow" }));
    await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
    expect(sent().workspaces[0].diId).toBe("di-1");
  });

  it("acts as me when I choose Me: no binding is sent", async () => {
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    await user.click(await screen.findByRole("radio", { name: "Me" }));
    expect(screen.getByText(/What it changes shows as Claude\./)).toBeTruthy();
    await user.click(await allow());
    await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
    expect(sent().workspaces[0].diId).toBeNull();
  });

  it("lists Me and each of my agents, defaults to the last bound one, and sends the one I pick (CREW-5)", async () => {
    const ws = mocks.workspace as Record<string, unknown>;
    ws.listApiKeys = rs.fn(async () => [
      { id: "k-old", createdBy: "u-me", diId: "di-1", createdAt: "2026-12-01T00:00:00.000Z" },
      { id: "k-new", createdBy: "u-me", diId: "di-2", createdAt: "2026-12-05T00:00:00.000Z" },
    ]);
    anw.listDis.mockResolvedValue([
      di({ face: "f1", role: "Pricing pages" }),
      di({ id: "di-2", name: "Wren", face: "f2", createdAt: "2026-11-02T00:00:00.000Z" }),
      di({ id: "di-3", name: "Juno", face: "f3", state: "paused" }),
    ]);
    try {
      const user = userEvent.setup();
      render(<OAuthConsentPage />);
      await waitFor(() =>
        expect(screen.getByRole("radio", { name: "Wren" }).getAttribute("aria-checked")).toBe(
          "true",
        ),
      );
      expect(screen.getAllByRole("radio").map((r) => r.getAttribute("aria-label"))).toEqual(
        expect.arrayContaining(["Me", "D.I. Mike", "Wren", "Juno"]),
      );
      expect(screen.getByRole("radio", { name: "Juno" }).hasAttribute("disabled")).toBe(true);
      await user.click(screen.getByRole("radio", { name: "D.I. Mike" }));
      await user.click(await allow());
      await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
      expect(sent().workspaces[0].diId).toBe("di-1");
    } finally {
      delete ws.listApiKeys;
    }
  });

  it("offers no choice with ANW off, a paused D.I. or only someone else's", async () => {
    for (const setup of [
      () => anw.isEnabled.mockResolvedValue(false),
      () => anw.listDis.mockResolvedValue([di({ state: "paused" })]),
      () => anw.listDis.mockResolvedValue([di({ principalId: "u-other", name: "D.I. Anna" })]),
    ]) {
      anw.isEnabled.mockResolvedValue(true);
      anw.listDis.mockResolvedValue([di()]);
      setup();
      const user = userEvent.setup();
      render(<OAuthConsentPage />);
      await allow();
      await waitFor(() => expect(anw.isEnabled).toHaveBeenCalled());
      expect(screen.queryByRole("radio", { name: /D\.I\./ })).toBeNull();
      await user.click(await allow());
      await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
      expect(sent().workspaces[0].diId).toBeNull();
      cleanup();
      rs.clearAllMocks();
      mocks.workspace.readOAuthRequest.mockResolvedValue(request([]));
      mocks.workspace.connectOAuthApp.mockResolvedValue(granted);
      mocks.workspace.list.mockResolvedValue(owned(["w1", "Studio"]));
    }
  });
});
