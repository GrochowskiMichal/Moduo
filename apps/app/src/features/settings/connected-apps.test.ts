// AO-12 · the level rules and words behind Connected apps and K6.
import { describe, expect, it } from "@rstest/core";

import { keyScopeCaps } from "./api-keys";
import {
  addableWorkspaces,
  AGENT_POLICY_TILES,
  AGENTS_PAUSE_NOTE,
  agentsLead,
  canControlAgents,
  connectedByLine,
  connectionLevel,
  disconnectAllCopy,
  levelScopes,
  levelWithin,
  lowerScopes,
  policyCaps,
  policyLine,
  removeFromWorkspaceCopy,
  workspaceCaps,
} from "./connected-apps";

const ALL_EDIT = {
  tasks: "edit",
  notes: "edit",
  calendar: "edit",
  email: "edit",
  contacts: "edit",
  chat: "edit",
  links: "edit",
};

describe("levels", () => {
  it("reads a stored map as K1's level", () => {
    expect(connectionLevel(ALL_EDIT)).toBe("edit");
    // A module the person can't reach (None) doesn't change the reading.
    expect(connectionLevel({ ...ALL_EDIT, email: "none" })).toBe("edit");
    expect(connectionLevel({ tasks: "view", notes: "view" })).toBe("view");
    expect(connectionLevel({ tasks: "edit", notes: "view" })).toBe("custom");
    expect(connectionLevel({})).toBe("none");
  });

  it("reads my own workspace's level within my access, as the consent screen does", () => {
    const editor = keyScopeCaps({ role: "editor", perms: ["tasks.edit", "notes.view"] });
    // Can edit for this editor: Tasks, Email and Links at Edit, Notes at View.
    expect(levelWithin(levelScopes("edit", editor), editor, "allowed")).toBe("edit");
    expect(levelWithin(levelScopes("view", editor), editor, "allowed")).toBe("view");
    expect(levelWithin({ tasks: "edit" }, editor, "allowed")).toBe("custom");
    expect(levelWithin(ALL_EDIT, editor, "view_only")).toBe("view");
    expect(levelWithin({}, editor, "allowed")).toBe("none");
  });

  it("Can edit and Can view never pass the person's access", () => {
    const editor = keyScopeCaps({ role: "editor", perms: ["tasks.edit", "notes.view"] });
    expect(levelScopes("edit", editor)).toMatchObject({
      tasks: "edit",
      notes: "view",
      calendar: "none",
    });
    expect(levelScopes("view", editor)).toMatchObject({ tasks: "view", notes: "view" });
  });

  it("the owner's policy caps what can be given", () => {
    const owner = keyScopeCaps({ role: "owner", perms: [] });
    expect(policyCaps("allowed", owner)).toEqual(owner);
    expect(policyCaps("view_only", owner).tasks).toBe("view");
    expect(Object.values(policyCaps("off", owner)).every((l) => l === "none")).toBe(true);
    expect(workspaceCaps(null, "allowed").tasks).toBe("none");
  });

  it("K6 lowers each module, never raises one", () => {
    expect(lowerScopes({ tasks: "edit", notes: "none", email: "view" }, "view")).toMatchObject({
      tasks: "view",
      notes: "none",
      email: "view",
    });
  });
});

describe("the add-a-workspace list", () => {
  const ws = (id: string, role: "owner" | "editor", perms: string[] = []) => ({
    id,
    name: id.toUpperCase(),
    role,
    perms,
  });

  it("offers my other workspaces, with the owner's and the role's reasons", () => {
    const list = addableWorkspaces(
      new Set(["a"]),
      [ws("a", "owner"), ws("b", "owner"), ws("c", "owner"), ws("d", "editor"), ws("e", "owner")],
      { b: "off", c: "view_only", e: "allowed" },
    );
    expect(list.map((w) => [w.id, w.blocked, w.viewOnly])).toEqual([
      ["b", "The owner has turned agents off", false],
      ["c", null, true],
      ["d", "Your role doesn't include API keys here", false],
      ["e", null, false],
    ]);
  });
});

describe("K6", () => {
  it("only owners and admins control agents", () => {
    expect(canControlAgents("owner")).toBe(true);
    expect(canControlAgents("admin")).toBe(true);
    expect(canControlAgents("editor")).toBe(false);
    expect(canControlAgents(null)).toBe(false);
  });

  it("speaks round-4's copy table", () => {
    expect(agentsLead("Becker Studio")).toBe(
      "Apps like Claude that people connect to Becker Studio.",
    );
    expect(AGENT_POLICY_TILES.map((t) => [t.title, t.line])).toEqual([
      ["Allowed", "Up to what each person can do"],
      ["View only", "Agents can read, not change"],
      ["Off", "No agents here"],
    ]);
    expect(connectedByLine("Tom Becker")).toBe("Connected by Tom Becker");
    expect(AGENTS_PAUSE_NOTE).toBe(
      "Turning agents off pauses every connection here. They come back when you allow agents again.",
    );
    expect(policyLine("off")).toBe("The owner has turned agents off");
    expect(policyLine("view_only")).toBe("The owner allows View only");
    expect(policyLine("allowed")).toBeNull();
  });

  it("new strings carry no banned words and no middle dot (AC23)", () => {
    const strings = [
      agentsLead("W"),
      AGENTS_PAUSE_NOTE,
      ...AGENT_POLICY_TILES.flatMap((t) => [t.title, t.line]),
      connectedByLine(null),
      disconnectAllCopy("Claude").title,
      disconnectAllCopy("Claude").body,
      removeFromWorkspaceCopy("Claude", "Anna", "W").title,
      removeFromWorkspaceCopy("Claude", "Anna", "W").body,
    ];
    for (const s of strings) {
      expect(s).not.toMatch(/please|just|simply|successfully|·/i);
    }
  });
});
