// The consent screen's offer to replace duplicate connections (MCPO-5
// follow-up; docs/decisions/mcp.md): Claude registers anew on every Connect,
// so the person's other "Claude" connections are listed with when each was
// made and last used, ticked unless one was used in the last two minutes, and
// what stays ticked is sent with Approve.
import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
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
      runtime: { workspace, chat },
      userId: "u-me",
      userEmail: "me@example.com",
      isSignedIn: true,
      loading: false,
    },
    navigate: rs.fn(),
  };
});

rs.mock("../../providers/auth-provider", () => ({ useAuth: () => mocks.auth }));
rs.mock("@tanstack/react-router", () => ({
  useNavigate: () => mocks.navigate,
  useSearch: () => ({ authorization_id: "auth-1" }),
}));
rs.mock("sonner", () => ({ toast: { success: rs.fn(), error: rs.fn() } }));

import { OAuthConsentPage } from "./oauth-consent-page";

const request = (others: OAuthConsentRequest["others"]): OAuthConsentRequest => ({
  authorizationId: "auth-1",
  clientId: "client-new",
  appName: "Claude",
  clientDomain: "claude.ai",
  clientScheme: "https",
  redirectUri: "https://claude.ai/api/mcp/auth_callback",
  connection: null,
  fullWorkspaceIds: [],
  others,
  heldRedirect: "https://claude.ai/api/mcp/auth_callback?code=abc&state=xyz",
});

const stale = {
  id: "conn-stale",
  workspaceId: "w1",
  name: "Claude",
  createdAt: "2026-10-21T09:00:00.000Z",
  lastUsedAt: "2026-10-22T10:00:00.000Z",
  recentlyUsed: false,
};
const live = {
  id: "conn-live",
  workspaceId: "w1",
  name: "Claude",
  createdAt: "2026-10-23T09:00:00.000Z",
  lastUsedAt: "2026-10-23T09:59:00.000Z",
  recentlyUsed: true,
};

beforeEach(() => {
  mocks.workspace.list.mockResolvedValue([
    { id: "w1", name: "Studio", owner_id: "u-me", workspace_members: [] },
  ]);
  mocks.workspace.connectOAuthApp.mockResolvedValue({
    id: "conn-new",
    created: true,
    movedFrom: null,
    replaced: [],
  });
});

afterEach(() => {
  cleanup();
  rs.clearAllMocks();
  rs.restoreAllMocks();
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
    expect(screen.getByText(/Last used just now/)).toBeTruthy();
    expect(screen.getAllByText(/^Connected /)).toHaveLength(2);
  });

  it("sends what stays ticked with Approve", async () => {
    mocks.workspace.readOAuthRequest.mockResolvedValue(request([live, stale]));
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    const boxes = await screen.findAllByRole("checkbox", {
      name: "Replace your other Claude connection",
    });
    await user.click(boxes[0]);
    await user.click(screen.getByRole("button", { name: /Approve/ }));
    await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
    expect(mocks.workspace.connectOAuthApp.mock.calls[0][0].replaceIds).toEqual([
      "conn-live",
      "conn-stale",
    ]);
  });

  it("replaces nothing when everything is unticked, and shows nothing when there are no others", async () => {
    mocks.workspace.readOAuthRequest.mockResolvedValue(request([stale]));
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    await user.click(
      await screen.findByRole("checkbox", { name: "Replace your other Claude connection" }),
    );
    await user.click(screen.getByRole("button", { name: /Approve/ }));
    await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
    expect(mocks.workspace.connectOAuthApp.mock.calls[0][0].replaceIds).toEqual([]);

    cleanup();
    mocks.workspace.readOAuthRequest.mockResolvedValue(request([]));
    render(<OAuthConsentPage />);
    await screen.findByRole("button", { name: /Approve/ });
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("where the consent screen says the sign-in returns (MOD-576)", () => {
  it("shows Claude's own return as checked", async () => {
    mocks.workspace.readOAuthRequest.mockResolvedValue(request([]));
    render(<OAuthConsentPage />);
    await screen.findByRole("button", { name: /Approve/ });
    expect(screen.getByText("claude.ai")).toBeTruthy();
    expect(screen.queryByText("Moduo hasn't checked this app.")).toBeNull();
  });

  it("never shows claude.ai for a redirect the browser sends elsewhere", async () => {
    mocks.workspace.readOAuthRequest.mockResolvedValue({
      ...request([]),
      // A server still on the old reading would answer claude.ai here.
      redirectUri: "https://x@claude.ai:@evil.com/cb",
      heldRedirect: null,
    });
    render(<OAuthConsentPage />);
    await screen.findByRole("button", { name: /Approve/ });
    expect(screen.queryByText("claude.ai")).toBeNull();
    expect(screen.getByText("Its website isn't known.", { exact: false })).toBeTruthy();
    expect(screen.getByText("Moduo hasn't checked this app.")).toBeTruthy();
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
  const runtime = mocks.auth.runtime as Record<string, unknown>;

  beforeEach(() => {
    runtime.anw = anw;
    anw.isEnabled.mockResolvedValue(true);
    anw.listDis.mockResolvedValue([di()]);
    mocks.workspace.readOAuthRequest.mockResolvedValue(request([]));
  });
  afterEach(() => {
    delete runtime.anw;
  });

  it("binds the connection to my D.I. by default", async () => {
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    const asDi = await screen.findByRole("radio", { name: "D.I. Mike" });
    expect(asDi.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: "Me" }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText(/attributed to “D.I. Mike”/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Approve/ }));
    await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
    expect(mocks.workspace.connectOAuthApp.mock.calls[0][0].diId).toBe("di-1");
    expect(anw.isEnabled).toHaveBeenCalledWith("w1");
  });

  it("acts as me when I choose Me: no binding is sent", async () => {
    const user = userEvent.setup();
    render(<OAuthConsentPage />);
    await user.click(await screen.findByRole("radio", { name: "Me" }));
    expect(screen.getByText(/“you · via Claude”/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Approve/ }));
    await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
    expect("diId" in mocks.workspace.connectOAuthApp.mock.calls[0][0]).toBe(false);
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
      await screen.findByRole("button", { name: /Approve/ });
      await waitFor(() => expect(anw.isEnabled).toHaveBeenCalled());
      expect(screen.queryByRole("radio", { name: /D\.I\./ })).toBeNull();
      await user.click(screen.getByRole("button", { name: /Approve/ }));
      await waitFor(() => expect(mocks.workspace.connectOAuthApp).toHaveBeenCalledTimes(1));
      expect("diId" in mocks.workspace.connectOAuthApp.mock.calls[0][0]).toBe(false);
      cleanup();
      rs.clearAllMocks();
      mocks.workspace.readOAuthRequest.mockResolvedValue(request([]));
      mocks.workspace.connectOAuthApp.mockResolvedValue({
        id: "conn-new",
        created: true,
        movedFrom: null,
        replaced: [],
      });
      mocks.workspace.list.mockResolvedValue([
        { id: "w1", name: "Studio", owner_id: "u-me", workspace_members: [] },
      ]);
    }
  });
});
