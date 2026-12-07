// MCPO-4 · consent model (specs/mcp-oauth.md AC5, AC7, AC9): defaults, the
// unchecked-app rule by domain, deny and duplicate connections.
// AO-11 · "multi-workspace choices" (specs/auth-onboarding.md AC18, AC19,
// AC20's payload): the workspaces, their levels and the one list Allow sends.
import type { PermissionKey } from "@contracts/vocabularies";
import { describe, expect, it } from "@rstest/core";

import { formatDate, formatStamp, formatWhen } from "../../lib/time-format";
import { DEFAULT_KEY_EXPIRY, DEFAULT_KEY_SCOPES, type KeyActor, toKeyScopes } from "./api-keys";
import {
  allowBlocker,
  connectedLine,
  type ConsentChoice,
  type ConsentRowWorkspace,
  coversLine,
  customCeilings,
  freedWorkspaceIds,
  grantEntries,
  initialRows,
  levelScopes,
  NO_KEYS_MESSAGE,
  NONE_ALLOW_MESSAGE,
  OFF_LINE,
  PICK_ONE_MESSAGE,
  reachedFor,
  type ReachedWorkspace,
  reachesChat,
  readAgentPolicy,
  rowLine,
  usableNames,
  VIEW_ONLY_LINE,
} from "./consent-workspaces";
import {
  agreedDomain,
  appDisplayName,
  askedFrom,
  otherAccountLine,
  chooseTitle,
  connectedAppLine,
  consentTitle,
  deniedRedirect,
  draftSource,
  expiredMessage,
  initialDraft,
  initialReplaceIds,
  isCheckedApp,
  neverMoreNote,
  otherConnectionLine,
  replaceIdsToSend,
  replaceLabel,
  returnsTo,
} from "./oauth-consent";

const owner: KeyActor = { role: "owner", perms: [] };
const keyManagerViewer: KeyActor = {
  role: "editor",
  perms: ["ws.api_keys", "tasks.view", "notes.view"] as PermissionKey[],
};
const plainMember: KeyActor = { role: "editor", perms: ["tasks.create"] as PermissionKey[] };

describe("consent model: the app", () => {
  it("names the app, falling back to where it returns to", () => {
    expect(appDisplayName({ appName: "Claude", clientDomain: "claude.ai" })).toBe("Claude");
    expect(appDisplayName({ appName: "  ", clientDomain: "localhost" })).toBe("localhost");
    expect(appDisplayName({ appName: null, clientDomain: null })).toBe("An app");
    // macro-oauth-client-name: a name that reads as Moduo, or carries invisible
    // characters, never reaches the screen as it was registered.
    expect(appDisplayName({ appName: "Moduo Support", clientDomain: "app.example" })).toBe(
      "app.example",
    );
    expect(appDisplayName({ appName: "Cla\u{200B}ude\u{202E}", clientDomain: "claude.ai" })).toBe(
      "Claude",
    );
    expect(consentTitle("Claude")).toBe("Claude wants to connect to your Moduo");
    expect(chooseTitle("Claude")).toBe("Choose what Claude can use");
    expect(askedFrom("claude.ai")).toBe("Asked from claude.ai");
    expect(askedFrom(null)).toBe("Its website isn't known.");
    expect(otherAccountLine("Claude")).toBe("To use another account, connect again from Claude.");
    expect(neverMoreNote("Claude", null)).toBe(
      "Claude never gets more than you can do in a workspace. What it changes shows as Claude.",
    );
    expect(neverMoreNote("Claude", "D.I. Mike")).toMatch(/shows as D\.I\. Mike\.$/);
  });

  it("checks apps only by where they return over https (and subdomains)", () => {
    for (const d of [
      "claude.ai",
      "anthropic.com",
      "openai.com",
      "chatgpt.com",
      "www.chatgpt.com",
      "Claude.AI",
    ]) {
      expect(isCheckedApp("https", d)).toBe(true);
    }
    for (const d of [
      "localhost",
      "claude.ai.evil.com",
      "notclaude.ai",
      "moduo-official.app",
      "",
      null,
    ]) {
      expect(isCheckedApp("https", d)).toBe(false);
    }
    // A local program's own scheme can name any host: never checked.
    expect(isCheckedApp("evilapp", "claude.ai")).toBe(false);
    expect(isCheckedApp("http", "claude.ai")).toBe(false);
    expect(isCheckedApp(null, "claude.ai")).toBe(false);
  });

  it("goes by the server's domain only where the browser reads the redirect the same way (MOD-576)", () => {
    const at = (redirectUri: string | null, clientDomain = "claude.ai", clientScheme = "https") =>
      agreedDomain({ clientScheme, clientDomain, redirectUri });
    expect(at("https://claude.ai/api/mcp/auth_callback")).toBe("claude.ai");
    expect(at("https://Claude.AI:443/cb?code=abc&state=xyz")).toBe("claude.ai");
    expect(at("http://localhost:33418/callback", "localhost", "http")).toBe("localhost");
    // The browser goes to evil.com: the userinfo ends at the last '@'.
    expect(at("https://x@claude.ai:@evil.com/cb")).toBeNull();
    expect(at("https://user:pw@claude.ai/cb")).toBeNull();
    expect(at("https://evil.com\\.claude.ai/cb")).toBeNull();
    expect(at("https://claude.ai.evil.com/cb")).toBeNull();
    // The browser makes punycode of 'İ'; it never reads openai.com.
    expect(at("https://openaİ.com/cb", "openai.com")).toBeNull();
    expect(at("evilapp://claude.ai/cb")).toBeNull();
    expect(at("not a url")).toBeNull();
    expect(at(null)).toBeNull();
    expect(at("https://claude.ai/cb", "")).toBeNull();
    expect(isCheckedApp("https", at("https://x@claude.ai:@evil.com/cb"))).toBe(false);
  });

  it("shows where the sign-in returns, scheme and all unless it's the web", () => {
    expect(returnsTo("https", "claude.ai")).toBe("claude.ai");
    expect(returnsTo("http", "localhost")).toBe("localhost");
    expect(returnsTo("evilapp", "claude.ai")).toBe("evilapp://claude.ai");
    expect(returnsTo(null, null)).toBeNull();
  });

  it("words an expired sign-in with the app, or 'your app'", () => {
    expect(expiredMessage("Claude")).toBe(
      "This sign-in link has expired. Go back to Claude and connect again.",
    );
    expect(expiredMessage(null)).toBe(
      "This sign-in link has expired. Go back to your app and connect again.",
    );
  });
});

describe("consent model: defaults and caps", () => {
  it("starts at the key card's defaults: Tasks View, 90 days, no private channels", () => {
    expect(initialDraft(null)).toEqual({
      scopes: { ...DEFAULT_KEY_SCOPES },
      expiry: DEFAULT_KEY_EXPIRY,
      includePrivateChat: false,
    });
    expect(DEFAULT_KEY_EXPIRY).toBe("90");
    expect(DEFAULT_KEY_SCOPES.tasks).toBe("view");
  });

  it("pre-fills a reconnect with what the connection holds now", () => {
    const draft = initialDraft({
      workspaceId: "w1",
      scopes: { tasks: "edit", chat: "view" },
      expiresAt: null,
      includePrivateChat: true,
    });
    expect(draft.scopes.tasks).toBe("edit");
    expect(draft.scopes.chat).toBe("view");
    expect(draft.scopes.notes).toBe("none");
    expect(draft.expiry).toBe("never");
    expect(draft.includePrivateChat).toBe(true);
    expect(
      initialDraft({
        workspaceId: "w1",
        scopes: {},
        expiresAt: "2027-01-01T00:00:00Z",
        includePrivateChat: false,
      }).expiry,
    ).toBe(DEFAULT_KEY_EXPIRY);
  });
});

describe("consent model: deny after Auth approved by itself", () => {
  it("drops the code and tells the app no on the same address and state", () => {
    const url = new URL(
      deniedRedirect("https://claude.ai/api/mcp/auth_callback?code=abc&state=xyz") ?? "",
    );
    expect(url.origin + url.pathname).toBe("https://claude.ai/api/mcp/auth_callback");
    expect(url.searchParams.get("code")).toBeNull();
    expect(url.searchParams.get("state")).toBe("xyz");
    expect(url.searchParams.get("error")).toBe("access_denied");
    expect(deniedRedirect("not a url")).toBeNull();
  });
});

describe("duplicate connections (MCPO-5 follow-up)", () => {
  const now = new Date("2026-10-23T15:00:00.000Z");
  const stale = {
    id: "c1",
    workspaceId: "w2",
    createdAt: "2026-10-21T09:00:00.000Z",
    lastUsedAt: "2026-10-22T10:00:00.000Z",
    recentlyUsed: false,
  };
  const live = {
    id: "c2",
    workspaceId: "w3",
    createdAt: "2026-10-23T14:00:00.000Z",
    lastUsedAt: "2026-10-23T14:59:30.000Z",
    recentlyUsed: true,
  };
  const never = { ...stale, id: "c3", lastUsedAt: null };
  const nameOf = (id: string) => ({ w2: "Elsewhere", w3: "Mine" })[id] ?? null;

  it("ticks every other connection except one used in the last two minutes", () => {
    expect(initialReplaceIds([live, stale, never])).toEqual(["c1", "c3"]);
    // Its levels couldn't be read: replacing it would end it unseen, so it stays unticked.
    expect(initialReplaceIds([{ ...stale, workspaces: [] }])).toEqual([]);
    expect(initialReplaceIds([{ ...stale, workspaces: [{}] }])).toEqual(["c1"]);
    expect(initialReplaceIds([live])).toEqual([]);
    expect(initialReplaceIds([])).toEqual([]);
  });

  it("starts expiry and private channels from the connection a ticked replacement ends", () => {
    const read = { ...stale, workspaces: [{}], expiresAt: null, includePrivateChat: true };
    expect(draftSource(null, [read])).toMatchObject({ expiresAt: null, includePrivateChat: true });
    expect(initialDraft(draftSource(null, [read]))).toMatchObject({
      expiry: "never",
      includePrivateChat: true,
    });
    // Not read, or recently used (so not ticked): the defaults.
    expect(draftSource(null, [stale])).toBeNull();
    expect(draftSource(null, [{ ...read, recentlyUsed: true }])).toBeNull();
    const own = {
      workspaceId: "w1",
      scopes: {},
      expiresAt: "2027-01-01",
      includePrivateChat: false,
    };
    expect(draftSource(own, [read])).toBe(own);
  });

  it("names the choice plainly", () => {
    expect(replaceLabel("Claude")).toBe("Replace your other Claude connection");
  });

  it("says when each was connected and last used, and every workspace it reaches, with no middle dot", () => {
    expect(otherConnectionLine(stale, nameOf, now)).toBe(
      `Connected ${formatDate(stale.createdAt, now)}. Last used ${formatWhen(stale.lastUsedAt, now)}. In Elsewhere.`,
    );
    expect(otherConnectionLine({ ...live, workspaceIds: ["w3", "w2"] }, nameOf, now)).toBe(
      `Connected ${formatDate(live.createdAt, now)}. Last used a moment ago. In Mine and Elsewhere.`,
    );
    expect(otherConnectionLine(never, () => null, now)).toBe(
      `Connected ${formatDate(never.createdAt, now)}. Never used. In another workspace.`,
    );
    for (const o of [stale, live, never])
      expect(otherConnectionLine(o, nameOf, now)).not.toContain("·");
  });

  it("sends only ticked ids that are still on offer", () => {
    expect(replaceIdsToSend([stale, live], ["c2", "gone", "c1"])).toEqual(["c1", "c2"]);
    expect(replaceIdsToSend([stale], [])).toEqual([]);
  });

  it("shows a connected app's date and last use to the minute in Settings", () => {
    const key = {
      oauthClientScheme: "https",
      oauthClientDomain: "claude.ai",
      createdAt: "2026-10-23T14:00:00.000Z",
      lastUsedAt: "2026-10-23T14:59:30.000Z",
    };
    expect(connectedAppLine(key, now)).toBe(
      `claude.ai · Connected ${formatStamp(key.createdAt, now)} · Last used ${formatStamp(key.lastUsedAt, now)}`,
    );
    expect(connectedAppLine({ ...key, lastUsedAt: null, oauthClientScheme: "someapp" }, now)).toBe(
      `someapp://claude.ai · Connected ${formatStamp(key.createdAt, now)} · Never used`,
    );
  });
});

describe("multi-workspace choices (AO-11)", () => {
  const ws = (
    id: string,
    name: string,
    actor: KeyActor,
    policy: ConsentRowWorkspace["policy"] = "allowed",
  ): ConsentRowWorkspace => ({ id, name, actor, policy });
  const studio = ws("w1", "Becker Studio", owner);
  const mine = ws("w2", "Tom's workspace", owner);
  const north = ws("w3", "Northwind Studio", keyManagerViewer);
  const viewOnly = ws("w4", "Viewonly Co", owner, "view_only");
  const off = ws("w5", "Acme Client Hub", owner, "off");
  const noKeys = ws("w6", "Guest House", plainMember);
  const all = [studio, mine, north, viewOnly, off, noKeys];
  const choice = (over: Partial<ConsentChoice> = {}): ConsentChoice => ({
    mode: "pick",
    allLevel: "edit",
    rows: initialRows(all, [], "w2"),
    diFor: () => null,
    ...over,
  });
  const edit = toKeyScopes(
    Object.fromEntries(
      ["tasks", "notes", "calendar", "email", "contacts", "chat", "links"].map((m) => [m, "edit"]),
    ),
  );
  const view = toKeyScopes(
    Object.fromEntries(
      ["tasks", "notes", "calendar", "email", "contacts", "chat", "links"].map((m) => [m, "view"]),
    ),
  );

  it("reads the owner's policy, Allowed where the database has no column yet", () => {
    expect(readAgentPolicy(undefined)).toBe("allowed");
    expect(readAgentPolicy(null)).toBe("allowed");
    expect(readAgentPolicy("view_only")).toBe("view_only");
    expect(readAgentPolicy("paused")).toBe("off");
  });

  it("ticks only the workspace the person came from, at Can edit (37a)", () => {
    const rows = initialRows(all, [], "w2");
    expect(
      Object.entries(rows)
        .filter(([, r]) => r.ticked)
        .map(([id]) => id),
    ).toEqual(["w2"]);
    expect(rows.w2.level).toBe("edit");
    // Came from somewhere agents can't be ticked: the first that allows them.
    expect(Object.entries(initialRows(all, [], "w5")).find(([, r]) => r.ticked)?.[0]).toBe("w1");
    // Came from a View only workspace: ticked at Can view.
    expect(initialRows(all, [], "w4").w4).toMatchObject({ ticked: true, level: "view" });
  });

  it("starts a returning app from every workspace it reaches, each at what it holds", () => {
    const rows = initialRows(
      all,
      [
        { workspaceId: "w1", scopes: edit, diId: null },
        { workspaceId: "w2", scopes: { tasks: "edit", notes: "view" }, diId: null },
        { workspaceId: "w3", scopes: view, diId: null },
        { workspaceId: "w5", scopes: edit, diId: null },
      ],
      "w2",
    );
    expect(rows.w1).toMatchObject({ ticked: true, level: "edit" });
    expect(rows.w2).toMatchObject({ ticked: true, level: "custom" });
    expect(rows.w2.custom).toMatchObject({ tasks: "edit", notes: "view", calendar: "none" });
    // View everywhere, within what the person can do there: reads as Can view.
    expect(rows.w3).toMatchObject({ ticked: true, level: "view" });
    // Off can't be ticked, even where it reaches.
    expect(rows.w5.ticked).toBe(false);
  });

  it("caps every level at the person's access and the owner's policy", () => {
    expect(levelScopes(north, "edit", toKeyScopes({}))).toMatchObject({
      tasks: "view",
      notes: "view",
      calendar: "none",
    });
    expect(levelScopes(viewOnly, "edit", toKeyScopes({}))).toEqual(view);
    expect(levelScopes(off, "edit", toKeyScopes({}))).toEqual(toKeyScopes({}));
    expect(levelScopes(studio, "custom", { ...toKeyScopes({}), notes: "edit" })).toMatchObject({
      tasks: "none",
      notes: "edit",
    });
    const ceilings = customCeilings(north);
    expect(ceilings.tasks).toEqual({ max: "view", why: "You can only view Tasks yourself." });
    expect(ceilings.calendar.why).toBe("You don't have access to Calendar yourself.");
    expect(customCeilings(viewOnly).tasks).toEqual({ max: "view", why: VIEW_ONLY_LINE });
    expect(customCeilings(studio).tasks).toEqual({ max: "edit", why: null });
  });

  it("says why a row is limited (K5), else the person's role", () => {
    expect(rowLine(viewOnly, false)).toBe("The owner allows View only");
    expect(rowLine(off, false)).toBe("The owner has turned agents off");
    expect(OFF_LINE).toBe("The owner has turned agents off");
    expect(rowLine(noKeys, false)).toBe("Your role doesn't include API keys here");
    expect(rowLine(studio, false)).toBe("Owner");
    expect(rowLine(north, false)).toBe("Member");
    expect(rowLine(studio, true)).toBe("Has 20 keys and connections");
  });

  it("sends the ticked rows at their levels, View only fixed at Can view, Off never", () => {
    const rows = initialRows(all, [], "w2");
    rows.w4 = { ...rows.w4, ticked: true, level: "edit" };
    rows.w5 = { ...rows.w5, ticked: true };
    rows.w6 = { ...rows.w6, ticked: true };
    const entries = grantEntries(all, [], choice({ rows }));
    expect(entries.map((e) => e.workspaceId)).toEqual(["w2", "w4"]);
    expect(entries[0].scopes).toEqual(edit);
    expect(entries[1].scopes).toEqual(view);
    expect(entries.every((e) => !e.restated)).toBe(true);
  });

  it("All covers exactly the workspaces that allow agents, and the line names them (38b)", () => {
    const entries = grantEntries(all, [], choice({ mode: "all", allLevel: "view" }));
    expect(entries.map((e) => e.workspaceId)).toEqual(["w1", "w2", "w3", "w4"]);
    expect(entries[2].scopes).toMatchObject({ tasks: "view", calendar: "none" });
    const names = usableNames(all, entries);
    expect(coversLine(names)).toBe(
      "Covers Becker Studio, Tom's workspace, Northwind Studio and Viewonly Co. Workspaces you join later aren't included; add them in Settings.",
    );
    expect(connectedLine(["Tom's workspace", "Becker Studio"])).toBe(
      "It can use Tom's workspace and Becker Studio. You can close this window.",
    );
  });

  it("restates an Off or View only workspace the app reaches, so it stays paused, not ended (AO-S5)", () => {
    const reached: ReachedWorkspace[] = [
      { workspaceId: "w4", scopes: { tasks: "edit", notes: "edit" }, diId: null },
      { workspaceId: "w5", scopes: { tasks: "edit" }, diId: "di-old" },
      { workspaceId: "w6", scopes: { tasks: "edit" }, diId: null },
    ];
    const rows = initialRows(all, reached, "w2");
    const entries = grantEntries(
      all,
      reached,
      choice({ rows, diFor: (id) => (id === "w5" ? "di-5" : null) }),
    );
    const byId = Object.fromEntries(entries.map((e) => [e.workspaceId, e]));
    // View only, ticked from the reconnect: its stored levels, not the Can view it shows.
    expect(byId.w4).toMatchObject({ restated: false, scopes: { tasks: "edit", notes: "edit" } });
    // Off: restated though its row can't be ticked.
    expect(byId.w5).toMatchObject({ restated: true, scopes: { tasks: "edit" }, diId: "di-5" });
    // No API keys there any more: the server refuses it, so it's left out (it ends).
    expect(byId.w6).toBeUndefined();
    // The paused one isn't named as usable.
    expect(usableNames(all, entries)).toEqual(["Viewonly Co"]);
  });

  it("leaves out an Off workspace where the person lost API keys, so Allow isn't refused", () => {
    const offNoKeys = ws("w7", "Lost Keys", plainMember, "off");
    const reached: ReachedWorkspace[] = [
      { workspaceId: "w7", scopes: { tasks: "edit" }, diId: null },
    ];
    const entries = grantEntries(
      [studio, offNoKeys],
      reached,
      choice({ rows: initialRows([studio, offNoKeys], reached, "w1") }),
    );
    expect(entries.map((e) => e.workspaceId)).toEqual(["w1"]);
    expect(
      allowBlocker({
        appName: "Claude",
        workspaces: [studio, offNoKeys],
        entries,
        fullWorkspaceIds: [],
        freedWorkspaceIds: [],
      }),
    ).toBeNull();
  });

  it("caps a restated workspace at the person's access now, and leaves out one that grants nothing", () => {
    const offNorth = { ...north, policy: "off" as const };
    const reached = [
      { workspaceId: "w3", scopes: { tasks: "edit", calendar: "edit" }, diId: null },
    ];
    const [entry] = grantEntries([offNorth], reached, choice({ rows: {} }));
    expect(entry.scopes).toMatchObject({ tasks: "view", calendar: "none" });
    const nothing = [{ workspaceId: "w3", scopes: { calendar: "edit" }, diId: null }];
    expect(grantEntries([offNorth], nothing, choice({ rows: {} }))).toEqual([]);
  });

  it("takes over what a replaced connection reached, at the most it held, and frees its places", () => {
    const others: Array<{ id: string; workspaceIds: string[]; workspaces: ReachedWorkspace[] }> = [
      {
        id: "o1",
        workspaceIds: ["w1", "w5"],
        workspaces: [
          { workspaceId: "w1", scopes: { tasks: "view" }, diId: null },
          { workspaceId: "w5", scopes: { tasks: "view", notes: "edit" }, diId: null },
        ],
      },
      {
        id: "o2",
        workspaceIds: ["w5"],
        workspaces: [{ workspaceId: "w5", scopes: { tasks: "edit" }, diId: null }],
      },
    ];
    const own = { workspaces: [{ workspaceId: "w1", scopes: { notes: "edit" }, diId: null }] };
    const reached = reachedFor({ connection: own, others }, ["o1", "o2"]);
    // The own connection wins where it is; elsewhere the most any replacement held.
    expect(reached.find((r) => r.workspaceId === "w1")?.scopes).toEqual({ notes: "edit" });
    expect(toKeyScopes(reached.find((r) => r.workspaceId === "w5")?.scopes)).toMatchObject({
      tasks: "edit",
      notes: "edit",
    });
    // Not replacing: nothing taken over.
    expect(reachedFor({ connection: null, others }, [])).toEqual([]);
    expect(freedWorkspaceIds(others, ["o1"]).sort()).toEqual(["w1", "w5"]);
    expect(freedWorkspaceIds(others, [])).toEqual([]);
  });

  it("turns Allow off with a reason that names the workspace", () => {
    const blocker = (over: Partial<Parameters<typeof allowBlocker>[0]>) =>
      allowBlocker({
        appName: "Claude",
        workspaces: all,
        entries: grantEntries(all, [], choice()),
        fullWorkspaceIds: [],
        freedWorkspaceIds: [],
        ...over,
      });
    expect(blocker({})).toBeNull();
    expect(blocker({ entries: [] })).toBe(PICK_ONE_MESSAGE);
    expect(blocker({ fullWorkspaceIds: ["w2"] })).toBe(
      "Tom's workspace has 20 keys and connections. Disconnect or revoke one in Settings → API keys first.",
    );
    expect(blocker({ fullWorkspaceIds: ["w2"], freedWorkspaceIds: ["w2"] })).toBeNull();
    const rows = initialRows(all, [], "w2");
    rows.w2 = { ...rows.w2, level: "custom", custom: toKeyScopes({}) };
    expect(blocker({ entries: grantEntries(all, [], choice({ rows })) })).toBe(
      "Give Claude access to at least one module in Tom's workspace.",
    );
    expect(blocker({ workspaces: [off], entries: [] })).toBe(NONE_ALLOW_MESSAGE);
    expect(blocker({ workspaces: [off, noKeys], entries: [] })).toBe(NONE_ALLOW_MESSAGE);
    expect(blocker({ workspaces: [noKeys], entries: [] })).toBe(NO_KEYS_MESSAGE);
  });

  it("asks about private channels only when an entry reaches Chat", () => {
    expect(reachesChat(grantEntries(all, [], choice()))).toBe(true);
    const rows = initialRows(all, [], "w2");
    rows.w2 = { ...rows.w2, level: "custom", custom: { ...toKeyScopes({}), tasks: "edit" } };
    expect(reachesChat(grantEntries(all, [], choice({ rows })))).toBe(false);
    // A paused workspace that reads Chat counts for what Allow sends, not for the question.
    const paused = [{ workspaceId: "w5", scopes: { chat: "view" }, diId: null }];
    const entries = grantEntries(all, paused, choice({ rows }));
    expect(reachesChat(entries)).toBe(false);
    expect(reachesChat(entries, { restated: true })).toBe(true);
  });
});
