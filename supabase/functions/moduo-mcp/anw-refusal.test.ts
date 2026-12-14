// ANW-1 AC1: calling an ANW tool in a workspace where ANW is off is refused in
// the server functions' words, not with advice to change the key's access.

import { describe, expect, it, rs } from "@rstest/core";

rs.mock("https://esm.sh/rrule@2.8.1?target=deno", () => ({ RRule: class {} }));

import { type ToolDef, toolRefusal } from "./registry.ts";

const probe = (name: string): ToolDef => ({
  name,
  description: "probe",
  inputSchema: { type: "object", properties: {} },
  access: "view",
  hints: "read",
  handler: async () => null,
});

describe("toolRefusal", () => {
  it("an ANW tool says it isn't available in this workspace", () => {
    expect(toolRefusal("anw", probe("anw_probe"))).toBe("Not available in this workspace.");
  });

  it("other modules keep the API-keys advice", () => {
    const words = toolRefusal("tasks", probe("tasks_probe"));
    expect(words).toContain("This API key can't use tasks_probe");
    expect(words).toContain("Settings → API keys");
  });
});
