// P17: the web page's Task view names the assignee from the workspace's people, as the
// Mac's side panel does.

import { describe, expect, it } from "@rstest/core";

import { webTaskPeople } from "./web-route";

const member = (userId: string, displayName: string | null) => ({ userId, displayName });

describe("webTaskPeople", () => {
  it("names you and a teammate by their workspace name", () => {
    const people = webTaskPeople([member("u1", "Ana Ruiz"), member("u2", "  ")], "u1");
    expect(people.selfId).toBe("u1");
    expect(people.nameOf("u1")).toBe("Ana Ruiz");
    // A blank name is unknown, so the Task view says "Teammate".
    expect(people.nameOf("u2")).toBeNull();
    expect(people.nameOf("nobody")).toBeNull();
  });

  it("works before the members load", () => {
    expect(webTaskPeople(undefined, null).nameOf("u1")).toBeNull();
  });
});
