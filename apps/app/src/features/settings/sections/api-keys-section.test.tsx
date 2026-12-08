// The scopes payload end to end: what the per-module None / View / Edit rows
// send to the runtime when a key is created or its access is edited, and how
// the permission model (creator cap, creator-only widening) shows up.
import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { TooltipProvider } from "../../../components/ui/tooltip";
import type { WorkspaceApiKey } from "../../../lib/runtime";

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
  const ownerWs = { id: "w1", name: "Studio", role: "owner" as const };
  return {
    workspace,
    chat,
    ownerWs,
    // One runtime object for the whole run, like AuthProvider's (held in state) —
    // a fresh one per render would re-run the section's key fetch every render.
    auth: { runtime: { workspace, chat }, userId: "u-me" },
    // Swapped by tests; stable between renders otherwise.
    ws: {
      current: {
        selectedWorkspace: ownerWs as { id: string; name: string; role: string },
        myPerms: [] as string[],
        members: [] as Array<Record<string, unknown>>,
        // AO-12's Connected apps reads my workspaces (none here: it has no runtime to call).
        workspaces: [] as Array<Record<string, unknown>>,
        can: (_key: string): boolean => true,
      },
    },
    toast: { success: rs.fn(), error: rs.fn() },
  };
});

rs.mock("../../../providers/auth-provider", () => ({ useAuth: () => mocks.auth }));
rs.mock("../../../providers/workspace-provider", () => ({ useWorkspace: () => mocks.ws.current }));
rs.mock("sonner", () => ({ toast: mocks.toast }));

import { ApiKeysSection } from "./api-keys-section";

const NONE = {
  tasks: "none",
  notes: "none",
  calendar: "none",
  email: "none",
  contacts: "none",
  chat: "none",
  links: "none",
};

function storedKey(
  scopes: Record<string, string>,
  overrides: Partial<WorkspaceApiKey> = {},
): WorkspaceApiKey {
  return {
    id: "k1",
    workspaceId: "w1",
    name: "Claude",
    keyPrefix: "moduo_sk_000000",
    scopes,
    createdBy: "u-me",
    createdAt: "2026-10-01T00:00:00Z",
    lastUsedAt: null,
    expiresAt: null,
    includePrivateChat: false,
    oauthClientId: null,
    oauthClientDomain: null,
    oauthClientScheme: null,
    ...overrides,
  };
}

const anna = {
  id: "m2",
  workspaceId: "w1",
  userId: "u-anna",
  role: "editor",
  roleId: null,
  overrides: {},
  perms: ["tasks.view", "tasks.create", "tasks.edit", "tasks.delete", "notes.view"],
  joinedAt: null,
  isActive: true,
  removedAt: null,
  displayName: "Anna",
  avatarUrl: null,
};

const ui = () => (
  <TooltipProvider>
    <ApiKeysSection />
  </TooltipProvider>
);

function renderSection() {
  const view = render(ui());
  return { user: userEvent.setup(), rerender: () => view.rerender(ui()) };
}

/** The None / View / Edit option for one module, inside `scope` (a card or a key row). */
function scopeOption(scope: HTMLElement, module: string, level: "None" | "View" | "Edit") {
  return within(within(scope).getByRole("radiogroup", { name: `${module} access` })).getByRole(
    "radio",
    { name: level },
  );
}

const newKeyCard = () => screen.getByLabelText("Name").closest("section") as HTMLElement;
const keyRow = (name: string) =>
  screen.getByText(name, { selector: "p" }).closest("li") as HTMLElement;
// Plain DOM reads (the repo's render tests don't type jest-dom's matchers).
const isChecked = (el: HTMLElement) => el.getAttribute("aria-checked") === "true";
const isDisabled = (el: HTMLElement) => (el as HTMLButtonElement).disabled;

beforeEach(() => {
  rs.clearAllMocks();
  mocks.chat.isEnabled.mockImplementation(() => Promise.resolve(true));
  mocks.ws.current = {
    selectedWorkspace: mocks.ownerWs,
    myPerms: [],
    members: [],
    workspaces: [],
    can: () => true,
  };
});
afterEach(cleanup);

describe("creating a key", () => {
  it("sends the scope each module row shows — every module spelled out, Chat included", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([]);
    mocks.workspace.createApiKey.mockResolvedValue({
      ...storedKey({ ...NONE, notes: "edit", email: "view", chat: "view" }),
      secret: "moduo_sk_secret",
    });
    const { user } = renderSection();
    await screen.findByText(/Nothing connected yet./);

    await user.type(screen.getByLabelText("Name"), "Claude");
    await user.click(scopeOption(newKeyCard(), "Tasks", "None"));
    await user.click(scopeOption(newKeyCard(), "Notes", "Edit"));
    await user.click(scopeOption(newKeyCard(), "Email", "View"));
    await user.click(scopeOption(newKeyCard(), "Chat", "View"));
    await user.click(screen.getByRole("button", { name: "Create key" }));

    await waitFor(() => expect(mocks.workspace.createApiKey).toHaveBeenCalledTimes(1));
    expect(mocks.workspace.createApiKey).toHaveBeenCalledWith({
      workspaceId: "w1",
      name: "Claude",
      scopes: { ...NONE, notes: "edit", email: "view", chat: "view" },
      expiresInDays: 90,
    });
    // Announced as ready (by an always-mounted region) — never the secret itself.
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain("Claude is ready."),
    );
    expect(screen.getByRole("status").textContent).not.toContain("moduo_sk_secret");
    expect(screen.getByText("moduo_sk_secret")).toBeTruthy();
    // The form resets to the default (read-only Tasks) for the next key.
    expect(isChecked(scopeOption(newKeyCard(), "Tasks", "View"))).toBe(true);
    expect(isChecked(scopeOption(newKeyCard(), "Notes", "None"))).toBe(true);
  });

  it("starts at read-only Tasks and sends that default as-is", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([]);
    mocks.workspace.createApiKey.mockResolvedValue({
      ...storedKey({ tasks: "view" }),
      secret: "s",
    });
    const { user } = renderSection();
    await screen.findByText(/Nothing connected yet./);

    await user.type(screen.getByLabelText("Name"), "Reader{Enter}");

    await waitFor(() => expect(mocks.workspace.createApiKey).toHaveBeenCalledTimes(1));
    expect(mocks.workspace.createApiKey.mock.calls[0][0].scopes).toEqual({
      ...NONE,
      tasks: "view",
    });
  });

  it("lets the key last 30 days, a year, or never, and goes back to 90 days for the next key", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([]);
    mocks.workspace.createApiKey.mockResolvedValue({
      ...storedKey({ tasks: "view" }),
      secret: "s",
    });
    const { user } = renderSection();
    await screen.findByText(/Nothing connected yet./);
    const expiry = () => within(screen.getByRole("radiogroup", { name: "Expires after" }));
    expect(isChecked(expiry().getByRole("radio", { name: "90 days" }))).toBe(true);

    await user.click(expiry().getByRole("radio", { name: "Never" }));
    await user.type(screen.getByLabelText("Name"), "Forever{Enter}");
    await waitFor(() => expect(mocks.workspace.createApiKey).toHaveBeenCalledTimes(1));
    expect(mocks.workspace.createApiKey.mock.calls[0][0].expiresInDays).toBeNull();
    await waitFor(() =>
      expect(isChecked(expiry().getByRole("radio", { name: "90 days" }))).toBe(true),
    );

    await user.click(expiry().getByRole("radio", { name: "1 year" }));
    await user.type(screen.getByLabelText("Name"), "Yearly{Enter}");
    await waitFor(() => expect(mocks.workspace.createApiKey).toHaveBeenCalledTimes(2));
    expect(mocks.workspace.createApiKey.mock.calls[1][0].expiresInDays).toBe(365);
  });

  it("says when a grant lists tools that need another module, and stops once they won't", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([]);
    const { user } = renderSection();
    await screen.findByText(/Nothing connected yet./);
    const note = "Moving scheduled tasks also needs Tasks: Edit.";
    // What a Calendar segment is described by: its hint, plus the note while one shows.
    const calendarDescription = () =>
      (scopeOption(newKeyCard(), "Calendar", "Edit").getAttribute("aria-describedby") ?? "")
        .split(" ")
        .map((id) => document.getElementById(id)?.textContent)
        .join(" ");

    expect(calendarDescription()).toBe("Events and scheduled tasks");
    await user.click(scopeOption(newKeyCard(), "Calendar", "Edit"));
    expect(calendarDescription()).toBe(`Events and scheduled tasks ${note}`);
    expect(screen.getByText(note, { selector: ".sr-only" })).toBeTruthy(); // announced once
    await user.click(scopeOption(newKeyCard(), "Tasks", "Edit"));
    expect(calendarDescription()).toBe("Events and scheduled tasks");
    expect(screen.queryByText(note)).toBeNull();
  });

  it("won't create a key that reaches nothing", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([]);
    const { user } = renderSection();
    await screen.findByText(/Nothing connected yet./);

    await user.type(screen.getByLabelText("Name"), "Nothing");
    await user.click(scopeOption(newKeyCard(), "Tasks", "None"));

    expect(isDisabled(screen.getByRole("button", { name: "Create key" }))).toBe(true);
    expect(screen.getByText("Give the key access to at least one module.")).toBeTruthy();
    await user.click(screen.getByLabelText("Name"));
    await user.keyboard("{Enter}"); // Enter-to-create obeys the same rule
    expect(mocks.workspace.createApiKey).not.toHaveBeenCalled();
  });

  it("never offers more than you can do yourself, and says why", async () => {
    // A member who can view Notes and work in Tasks, nothing else.
    mocks.ws.current = {
      selectedWorkspace: { id: "w1", name: "Studio", role: "editor" },
      myPerms: ["tasks.view", "tasks.edit", "notes.view"],
      members: [],
      workspaces: [],
      can: (key: string) => key === "ws.api_keys",
    };
    mocks.workspace.listApiKeys.mockResolvedValue([]);
    renderSection();
    await screen.findByText(/Nothing connected yet./);

    expect(isDisabled(scopeOption(newKeyCard(), "Notes", "Edit"))).toBe(true);
    expect(isDisabled(scopeOption(newKeyCard(), "Notes", "View"))).toBe(false);
    expect(within(newKeyCard()).getByText("You can only view Notes yourself.")).toBeTruthy();
    expect(isDisabled(scopeOption(newKeyCard(), "Contacts", "View"))).toBe(true);
    expect(
      within(newKeyCard()).getByText("You don't have access to Contacts yourself."),
    ).toBeTruthy();
    expect(isDisabled(scopeOption(newKeyCard(), "Tasks", "Edit"))).toBe(false);
  });

  it("starts at nothing when your role can't see Tasks, rather than offering a key it would refuse", async () => {
    mocks.ws.current = {
      selectedWorkspace: { id: "w1", name: "Studio", role: "editor" },
      myPerms: ["notes.view"],
      members: [],
      workspaces: [],
      can: (key: string) => key === "ws.api_keys",
    };
    mocks.workspace.listApiKeys.mockResolvedValue([]);
    const { user } = renderSection();
    await screen.findByText(/Nothing connected yet./);

    expect(isChecked(scopeOption(newKeyCard(), "Tasks", "None"))).toBe(true);
    await user.type(screen.getByLabelText("Name"), "Reader");
    expect(isDisabled(screen.getByRole("button", { name: "Create key" }))).toBe(true);
  });

  it("notes the plan when chat isn't on for this workspace", async () => {
    mocks.chat.isEnabled.mockImplementation(() => Promise.resolve(false));
    mocks.workspace.listApiKeys.mockResolvedValue([]);
    renderSection();
    await screen.findByText(/Nothing connected yet./);
    expect(
      await within(newKeyCard()).findByText("Chat is on the Duo and Team plans."),
    ).toBeTruthy();
  });

  it("hands a late secret over in a toast after a switch mid-create, leaving the new workspace alone", async () => {
    mocks.workspace.listApiKeys.mockImplementation(async (workspaceId: string) =>
      workspaceId === "w2"
        ? [storedKey({ tasks: "edit" }, { id: "k9", workspaceId: "w2", name: "Side bot" })]
        : [],
    );
    let finishCreate: (value: unknown) => void = () => {};
    mocks.workspace.createApiKey.mockReturnValue(
      new Promise((resolve) => {
        finishCreate = resolve;
      }),
    );
    const { user, rerender } = renderSection();
    await screen.findByText(/Nothing connected yet./);

    await user.type(screen.getByLabelText("Name"), "Claude");
    await user.click(screen.getByRole("button", { name: "Create key" }));
    mocks.ws.current = {
      ...mocks.ws.current,
      selectedWorkspace: { id: "w2", name: "Side project", role: "owner" },
    };
    rerender();
    await screen.findByText("Side bot");
    await act(async () =>
      finishCreate({ ...storedKey({ tasks: "view" }), secret: "moduo_sk_late" }),
    );

    expect(mocks.toast.success).toHaveBeenCalledWith(
      "Claude is ready in Studio.",
      expect.objectContaining({
        duration: Infinity,
        action: expect.objectContaining({ label: "Copy key" }),
      }),
    );
    expect(screen.queryByText("moduo_sk_late")).toBeNull(); // not revealed in Side project's view
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Claude"); // not reset by the late create
    expect(screen.getByText("Side bot")).toBeTruthy(); // w2's list stands
    expect(mocks.workspace.listApiKeys.mock.calls.map(([id]) => id)).toEqual(["w1", "w2"]);
  });
});

describe("a key's row", () => {
  it("says who each key acts as", async () => {
    mocks.ws.current = { ...mocks.ws.current, members: [anna] };
    mocks.workspace.listApiKeys.mockResolvedValue([
      storedKey({ tasks: "view" }, { id: "k1", name: "Mine" }),
      storedKey({ tasks: "view" }, { id: "k2", name: "Annas", createdBy: "u-anna" }),
      storedKey({ tasks: "view" }, { id: "k3", name: "Gone", createdBy: "u-left" }),
      storedKey({ tasks: "view" }, { id: "k4", name: "Old", createdBy: null }),
    ]);
    renderSection();
    await screen.findByText("Mine");

    expect(within(keyRow("Mine")).getByText("Acts as you")).toBeTruthy();
    expect(within(keyRow("Annas")).getByText("Acts as Anna")).toBeTruthy();
    expect(
      within(keyRow("Gone")).getByText("Acts as a former member, so it has no access"),
    ).toBeTruthy();
    expect(within(keyRow("Gone")).getByText("No access")).toBeTruthy();
    expect(within(keyRow("Old")).getByText(/can't connect/)).toBeTruthy();
  });

  it("doesn't call a teammate's key dead while the member list hasn't loaded", async () => {
    mocks.ws.current = { ...mocks.ws.current, members: [] };
    mocks.workspace.listApiKeys.mockResolvedValue([
      storedKey({ tasks: "edit", notes: "view" }, { name: "Annas", createdBy: "u-anna" }),
    ]);
    renderSection();
    await screen.findByText("Annas");
    expect(within(keyRow("Annas")).getByText("Acts as a workspace member")).toBeTruthy();
    expect(within(keyRow("Annas")).getByText("Edit: Tasks · View: Notes")).toBeTruthy();
    expect(within(keyRow("Annas")).queryByText(/former member/)).toBeNull();
  });

  it("shows what a key can actually do: its scopes, capped by its creator", async () => {
    mocks.ws.current = { ...mocks.ws.current, members: [anna] };
    mocks.workspace.listApiKeys.mockResolvedValue([
      storedKey({ tasks: "edit", notes: "edit" }, { name: "Annas", createdBy: "u-anna" }),
    ]);
    renderSection();
    await screen.findByText("Annas");
    // Anna can only view Notes, so her key can too.
    expect(within(keyRow("Annas")).getByText("Edit: Tasks · View: Notes")).toBeTruthy();
    expect(within(keyRow("Annas")).getByText(/Limited to what Anna can do/)).toBeTruthy();
  });
});

describe("editing a key's access", () => {
  it("saves the whole map and shows what the server stored", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([storedKey({ tasks: "view" })]);
    // The server answers with more than the draft (e.g. another change merged in).
    mocks.workspace.setApiKeyScopes.mockResolvedValue({
      ...NONE,
      tasks: "view",
      calendar: "edit",
      links: "view",
    });
    const { user } = renderSection();
    await screen.findByText("View: Tasks");

    await user.click(
      within(keyRow("Claude")).getByRole("button", { name: "Edit access for Claude" }),
    );
    const save = within(keyRow("Claude")).getByRole("button", { name: "Save" });
    expect(isDisabled(save)).toBe(true); // nothing changed yet

    await user.click(scopeOption(keyRow("Claude"), "Calendar", "Edit"));
    expect(isDisabled(save)).toBe(false);
    await user.click(save);

    await waitFor(() => expect(mocks.workspace.setApiKeyScopes).toHaveBeenCalledTimes(1));
    expect(mocks.workspace.setApiKeyScopes).toHaveBeenCalledWith("k1", {
      ...NONE,
      tasks: "view",
      calendar: "edit",
    });
    await screen.findByText("Edit: Calendar · View: Tasks, Links");
    expect(within(keyRow("Claude")).queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("lets you lower someone else's key, never raise it", async () => {
    mocks.ws.current = { ...mocks.ws.current, members: [anna] };
    mocks.workspace.listApiKeys.mockResolvedValue([
      storedKey({ tasks: "edit", notes: "view" }, { name: "Annas", createdBy: "u-anna" }),
    ]);
    mocks.workspace.setApiKeyScopes.mockResolvedValue({ ...NONE, tasks: "view", notes: "view" });
    const { user } = renderSection();
    await screen.findByText("Annas");

    await user.click(
      within(keyRow("Annas")).getByRole("button", { name: "Edit access for Annas" }),
    );
    expect(isDisabled(scopeOption(keyRow("Annas"), "Notes", "Edit"))).toBe(true);
    expect(isDisabled(scopeOption(keyRow("Annas"), "Email", "View"))).toBe(true);
    // Said once above the rows, not under each one, and read out with the
    // group (the greyed-out levels can't take focus to say it themselves).
    expect(
      within(keyRow("Annas")).getAllByText(
        "Only Anna can give this key more access. You can lower it or revoke it.",
      ).length,
    ).toBe(1);
    const group = within(keyRow("Annas")).getByRole("group", { name: "Annas access" });
    const reason = document.getElementById(group.getAttribute("aria-describedby") ?? "");
    expect(reason?.textContent).toBe(
      "Only Anna can give this key more access. You can lower it or revoke it.",
    );

    await user.click(scopeOption(keyRow("Annas"), "Tasks", "View"));
    await user.click(within(keyRow("Annas")).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocks.workspace.setApiKeyScopes).toHaveBeenCalledTimes(1));
    expect(mocks.workspace.setApiKeyScopes).toHaveBeenCalledWith("k1", {
      ...NONE,
      tasks: "view",
      notes: "view",
    });
  });

  it("won't save a key down to no access", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([storedKey({ tasks: "view" })]);
    const { user } = renderSection();
    await screen.findByText("View: Tasks");

    await user.click(
      within(keyRow("Claude")).getByRole("button", { name: "Edit access for Claude" }),
    );
    await user.click(scopeOption(keyRow("Claude"), "Tasks", "None"));

    expect(isDisabled(within(keyRow("Claude")).getByRole("button", { name: "Save" }))).toBe(true);
    expect(
      within(keyRow("Claude")).getByText(/Give the key access to at least one module/),
    ).toBeTruthy();
    expect(mocks.workspace.setApiKeyScopes).not.toHaveBeenCalled();
  });

  it("reads a stored admin as None and never sends it back", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([storedKey({ tasks: "admin", notes: "edit" })]);
    mocks.workspace.setApiKeyScopes.mockResolvedValue({ ...NONE, notes: "edit", links: "view" });
    const { user } = renderSection();
    await screen.findByText("Edit: Notes");

    await user.click(
      within(keyRow("Claude")).getByRole("button", { name: "Edit access for Claude" }),
    );
    expect(isChecked(scopeOption(keyRow("Claude"), "Tasks", "None"))).toBe(true);
    await user.click(scopeOption(keyRow("Claude"), "Links", "View"));
    await user.click(within(keyRow("Claude")).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(mocks.workspace.setApiKeyScopes).toHaveBeenCalledTimes(1));
    const sent = mocks.workspace.setApiKeyScopes.mock.calls[0][1];
    expect(sent).toEqual({ ...NONE, notes: "edit", links: "view" });
    expect(Object.values(sent)).not.toContain("admin");
  });

  it("keeps the editor open with the draft when saving fails", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([storedKey({ tasks: "view" })]);
    mocks.workspace.setApiKeyScopes.mockRejectedValue(
      new Error("Your role doesn't include API keys in this workspace."),
    );
    const { user } = renderSection();
    await screen.findByText("View: Tasks");

    await user.click(
      within(keyRow("Claude")).getByRole("button", { name: "Edit access for Claude" }),
    );
    await user.click(scopeOption(keyRow("Claude"), "Email", "View"));
    await user.click(within(keyRow("Claude")).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(mocks.toast.error).toHaveBeenCalledWith(
        "Your role doesn't include API keys in this workspace.",
      ),
    );
    expect(isChecked(scopeOption(keyRow("Claude"), "Email", "View"))).toBe(true);
    expect(screen.getByText("View: Tasks")).toBeTruthy();
  });

  it("Cancel discards the draft", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([storedKey({ tasks: "view" })]);
    const { user } = renderSection();
    await screen.findByText("View: Tasks");

    await user.click(
      within(keyRow("Claude")).getByRole("button", { name: "Edit access for Claude" }),
    );
    await user.click(scopeOption(keyRow("Claude"), "Notes", "Edit"));
    await user.click(within(keyRow("Claude")).getByRole("button", { name: "Cancel" }));
    await user.click(
      within(keyRow("Claude")).getByRole("button", { name: "Edit access for Claude" }),
    );

    expect(isChecked(scopeOption(keyRow("Claude"), "Notes", "None"))).toBe(true);
    expect(mocks.workspace.setApiKeyScopes).not.toHaveBeenCalled();
  });
});

describe("without the API keys permission", () => {
  it("explains instead of showing the form", async () => {
    mocks.ws.current = { ...mocks.ws.current, can: () => false };
    renderSection();
    expect(screen.getByText(/Your role doesn.t include API keys in this workspace/)).toBeTruthy();
    expect(screen.queryByLabelText("Name")).toBeNull();
    expect(mocks.workspace.listApiKeys).not.toHaveBeenCalled();
  });
});

describe("key expiry and staleness on a row", () => {
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  const ahead = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

  it("shows an expired key as expired, takes its Edit access button away and still lets it be revoked", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([
      storedKey({ tasks: "view" }, { expiresAt: ago(2), lastUsedAt: ago(3) }),
    ]);
    renderSection();
    const row = await waitFor(() => keyRow("Claude"));
    expect(within(row).getByText(/^Expired .+\d{4}\./).textContent).toContain(
      "It no longer connects",
    );
    expect(
      (within(row).getByRole("button", { name: "Edit access for Claude" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(within(row).getByRole("button", { name: "Revoke Claude" })).toBeTruthy();
  });

  it("says how long a key has left in its last week, and nothing when it never expires", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([
      storedKey(
        { tasks: "view" },
        { id: "k1", name: "Soon", expiresAt: ahead(3), lastUsedAt: ago(1) },
      ),
      storedKey(
        { tasks: "view" },
        { id: "k2", name: "Forever", expiresAt: null, lastUsedAt: ago(1) },
      ),
    ]);
    renderSection();
    const soon = await waitFor(() => keyRow("Soon"));
    expect(within(soon).getByText(/^Expires in \d days$/)).toBeTruthy();
    expect(within(keyRow("Forever")).queryByText(/Expire/)).toBeNull();
  });

  it("nudges to revoke a key nobody has used for two months", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([
      storedKey({ tasks: "view" }, { createdAt: ago(120), lastUsedAt: ago(75) }),
    ]);
    renderSection();
    const row = await waitFor(() => keyRow("Claude"));
    expect(within(row).getByText(/^Unused for 75 days/)).toBeTruthy();
  });
});

describe("the key's private channels switch (CV-21)", () => {
  const privateSwitch = () =>
    within(keyRow("Claude")).getByRole("switch", { name: "Include private channels I'm in" });

  it("shows only once the key reads chat, and turns on through its own call", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([storedKey({ ...NONE, tasks: "view" })]);
    mocks.workspace.setApiKeyPrivateChat.mockResolvedValue(true);
    const { user } = renderSection();
    await screen.findByText("View: Tasks");
    await user.click(
      within(keyRow("Claude")).getByRole("button", { name: "Edit access for Claude" }),
    );
    expect(within(keyRow("Claude")).queryByRole("switch")).toBeNull();

    await user.click(scopeOption(keyRow("Claude"), "Chat", "View"));
    expect(isChecked(privateSwitch())).toBe(false);
    await user.click(privateSwitch());
    await waitFor(() =>
      expect(mocks.workspace.setApiKeyPrivateChat).toHaveBeenCalledWith("k1", true),
    );
    await waitFor(() => expect(isChecked(privateSwitch())).toBe(true));
    // Not part of the scopes map: nothing went through the scopes call.
    expect(mocks.workspace.setApiKeyScopes).not.toHaveBeenCalled();
  });

  it("on someone else's key: can't turn it on, can turn it off", async () => {
    mocks.ws.current = { ...mocks.ws.current, members: [anna] };
    mocks.workspace.listApiKeys.mockResolvedValue([
      storedKey({ ...NONE, chat: "view" }, { createdBy: "u-anna" }),
    ]);
    const { user } = renderSection();
    await screen.findByText("Claude", { selector: "p" });
    await user.click(
      within(keyRow("Claude")).getByRole("button", { name: "Edit access for Claude" }),
    );
    expect(isDisabled(privateSwitch())).toBe(true);
    within(keyRow("Claude")).getByText("Only Anna can turn this on. You can turn it off.");
    cleanup();

    mocks.workspace.listApiKeys.mockResolvedValue([
      storedKey({ ...NONE, chat: "view" }, { createdBy: "u-anna", includePrivateChat: true }),
    ]);
    mocks.workspace.setApiKeyPrivateChat.mockResolvedValue(false);
    const second = renderSection();
    await screen.findByText("Claude", { selector: "p" });
    await second.user.click(
      within(keyRow("Claude")).getByRole("button", { name: "Edit access for Claude" }),
    );
    expect(isDisabled(privateSwitch())).toBe(false);
    await second.user.click(privateSwitch());
    await waitFor(() =>
      expect(mocks.workspace.setApiKeyPrivateChat).toHaveBeenCalledWith("k1", false),
    );
  });
});

describe("connected apps in the list (MCPO-4, AC8, AC11)", () => {
  const claudeApp = () =>
    storedKey(
      { tasks: "view" },
      {
        id: "c1",
        name: "Claude",
        keyPrefix: null,
        oauthClientId: "client-1",
        oauthClientDomain: "claude.ai",
        oauthClientScheme: "https",
        lastUsedAt: "2026-10-20T10:00:00Z",
      },
    );

  it("shows a connection as a Connected app, with no secret or prefix", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([
      claudeApp(),
      storedKey({ tasks: "view" }, { id: "k2", name: "Nightly import" }),
    ]);
    renderSection();
    const row = await waitFor(() => keyRow("Claude"));
    expect(within(row).getByText("Connected app")).toBeTruthy();
    expect(within(row).getByText(/^claude\.ai · Connected .+ · Last used /)).toBeTruthy();
    expect(row.textContent).not.toContain("moduo_sk_");
    expect(row.textContent).not.toContain("null");
    expect(within(row).getByText("Acts as you")).toBeTruthy();
    expect(within(row).getByRole("button", { name: "Edit access for Claude" })).toBeTruthy();
    // A pasted key keeps its prefix and no badge.
    const key = keyRow("Nightly import");
    expect(within(key).queryByText("Connected app")).toBeNull();
    expect(key.textContent).toContain("moduo_sk_000000");
    expect(screen.getByText("Connected apps and keys · 2")).toBeTruthy();
  });

  it("shows an app that returns through its own scheme with that scheme, and as unchecked", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([
      storedKey(
        { tasks: "view" },
        {
          id: "c2",
          name: "Claude",
          keyPrefix: null,
          oauthClientId: "client-2",
          oauthClientDomain: "claude.ai",
          oauthClientScheme: "someapp",
        },
      ),
    ]);
    renderSection();
    const row = await waitFor(() => keyRow("Claude"));
    expect(
      within(row).getByText(/^someapp:\/\/claude\.ai · Connected .+ · Never used$/),
    ).toBeTruthy();
    expect(within(row).getByText("Moduo hasn't checked this app.")).toBeTruthy();
  });

  it("reads a connection made before the scheme was stored as unchecked", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([
      storedKey(
        { tasks: "view" },
        {
          id: "c3",
          name: "Claude",
          keyPrefix: null,
          oauthClientId: "client-3",
          oauthClientDomain: "claude.ai",
          oauthClientScheme: null,
        },
      ),
    ]);
    renderSection();
    const row = await waitFor(() => keyRow("Claude"));
    expect(within(row).getByText(/^claude\.ai · Connected .+ · Never used$/)).toBeTruthy();
    expect(within(row).getByText("Moduo hasn't checked this app.")).toBeTruthy();
  });

  it("keeps the checked https app free of the unchecked note", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([claudeApp()]);
    renderSection();
    const row = await waitFor(() => keyRow("Claude"));
    expect(within(row).queryByText("Moduo hasn't checked this app.")).toBeNull();
  });

  it("disconnects with its own wording, through disconnectApp", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([claudeApp()]);
    mocks.workspace.disconnectApp.mockResolvedValue(undefined);
    const { user } = renderSection();
    const row = await waitFor(() => keyRow("Claude"));
    await user.click(within(row).getByRole("button", { name: "Disconnect Claude" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Disconnect Claude?")).toBeTruthy();
    expect(
      // My own connection ends in every workspace it reaches (AO-S4, AO-12).
      within(dialog).getByText(
        "It loses access to every workspace at once. You can connect it again from the app.",
      ),
    ).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(mocks.workspace.disconnectApp).toHaveBeenCalledTimes(1));
    expect(mocks.workspace.disconnectApp.mock.calls[0][0].id).toBe("c1");
    expect(mocks.workspace.revokeApiKey).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText("Connected app")).toBeNull());
  });

  it("renames a row its own person holds", async () => {
    // Focus goes back to the Rename button, whose tooltip measures itself.
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    mocks.workspace.listApiKeys.mockResolvedValue([claudeApp()]);
    mocks.workspace.renameApiKey.mockResolvedValue("Claude (work)");
    const { user } = renderSection();
    const row = await waitFor(() => keyRow("Claude"));
    await user.click(within(row).getByRole("button", { name: "Rename Claude" }));
    const field = screen.getByRole("textbox", { name: "Name for Claude" });
    await user.clear(field);
    await user.type(field, "Claude (work){Enter}");
    await waitFor(() =>
      expect(mocks.workspace.renameApiKey).toHaveBeenCalledWith("c1", "Claude (work)"),
    );
    expect(await screen.findByText("Claude (work)", { selector: "p" })).toBeTruthy();
  });

  it("offers no rename on a teammate's row (the name is their trail label)", async () => {
    mocks.ws.current = { ...mocks.ws.current, members: [anna] };
    mocks.workspace.listApiKeys.mockResolvedValue([{ ...claudeApp(), createdBy: "u-anna" }]);
    renderSection();
    const row = await waitFor(() => keyRow("Claude"));
    expect(within(row).queryByRole("button", { name: "Rename Claude" })).toBeNull();
    expect(within(row).getByRole("button", { name: "Disconnect Claude" })).toBeTruthy();
  });

  it("leads the Connector card with connecting by URL; keys sit under scripts", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([]);
    renderSection();
    await screen.findByText(/Nothing connected yet./);
    const connector = screen.getByText("Connector").parentElement as HTMLElement;
    expect(connector.textContent).toContain(
      "Add Moduo as a connector in Claude, ChatGPT or Claude Code with this URL.",
    );
    expect(
      within(connector).getByText("https://example.supabase.co/functions/v1/moduo-mcp"),
    ).toBeTruthy();
    expect(within(connector).getByRole("button", { name: "Copy connector URL" })).toBeTruthy();
    expect(screen.getByText("For scripts and tools that can't sign in")).toBeTruthy();
  });
});

describe("acting as my D.I. (ANW-3)", () => {
  const myDi = {
    id: "di-1",
    workspaceId: "w1",
    principalId: "u-me",
    name: "D.I. Mike",
    mandate: {},
    state: "active",
    requestsFromOthers: "ask",
    handsOff: false,
    createdAt: "2026-11-01T00:00:00Z",
    updatedAt: "2026-11-01T00:00:00Z",
    revokedAt: null,
  };
  const anw = { isEnabled: rs.fn(), listDis: rs.fn() };
  const runtime = mocks.auth.runtime as Record<string, unknown>;

  beforeEach(() => {
    runtime.anw = anw;
    anw.isEnabled.mockResolvedValue(true);
    anw.listDis.mockResolvedValue([myDi]);
    mocks.ws.current = { ...mocks.ws.current, anwEnabled: true } as typeof mocks.ws.current;
    mocks.workspace.createApiKey.mockResolvedValue({
      ...storedKey({ ...NONE, tasks: "view" }, { diId: "di-1" }),
      secret: "moduo_sk_secret",
    });
  });
  afterEach(() => {
    delete runtime.anw;
  });

  it("a new key acts as my D.I. by default and sends the binding", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([]);
    const { user } = renderSection();
    const asDi = await screen.findByRole("radio", { name: "D.I. Mike" });
    expect(asDi.getAttribute("aria-checked")).toBe("true");
    await user.type(screen.getByLabelText("Name"), "Nightly");
    await user.click(screen.getByRole("button", { name: "Create key" }));
    await waitFor(() => expect(mocks.workspace.createApiKey).toHaveBeenCalledTimes(1));
    expect(mocks.workspace.createApiKey.mock.calls[0][0].diId).toBe("di-1");
  });

  it("acting as me sends no binding", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([]);
    const { user } = renderSection();
    await user.click(await screen.findByRole("radio", { name: "Me" }));
    await user.type(screen.getByLabelText("Name"), "Nightly");
    await user.click(screen.getByRole("button", { name: "Create key" }));
    await waitFor(() => expect(mocks.workspace.createApiKey).toHaveBeenCalledTimes(1));
    expect("diId" in mocks.workspace.createApiKey.mock.calls[0][0]).toBe(false);
  });

  it("a bound key says it acts as the D.I.", async () => {
    mocks.workspace.listApiKeys.mockResolvedValue([
      storedKey({ ...NONE, tasks: "view" }, { diId: "di-1" }),
    ]);
    renderSection();
    await screen.findByText("Acts as D.I. Mike");
  });

  it("with ANW off there is no choice and nothing is read", async () => {
    mocks.ws.current = { ...mocks.ws.current, anwEnabled: false } as typeof mocks.ws.current;
    mocks.workspace.listApiKeys.mockResolvedValue([]);
    renderSection();
    await screen.findByText(/Nothing connected yet./);
    expect(screen.queryByRole("radio", { name: "D.I. Mike" })).toBeNull();
    expect(anw.listDis).not.toHaveBeenCalled();
  });
});
