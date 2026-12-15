import { describe, expect, it, rs } from "@rstest/core";

import { learnPick } from "./learn";

const row = { entity_type: "note", entity_id: "6f1c2a40-1b2c-4d5e-8f90-0a1b2c3d4e5f" };

describe("learnPick (SN-12)", () => {
  it("records the pick with the query typed, trimmed", () => {
    const recordPick = rs.fn(async () => {});
    learnPick({ recordPick }, "ws-1", "  wombat ", row);
    expect(recordPick).toHaveBeenCalledWith({
      workspaceId: "ws-1",
      query: "wombat",
      type: "note",
      id: row.entity_id,
    });
  });

  it("learns nothing without letters to learn from, a workspace or a runtime", () => {
    const recordPick = rs.fn(async () => {});
    learnPick({ recordPick }, "ws-1", "", row);
    learnPick({ recordPick }, "ws-1", " w ", row);
    learnPick({ recordPick }, null, "wombat", row);
    learnPick(null, "ws-1", "wombat", row);
    expect(recordPick).not.toHaveBeenCalled();
  });

  it("a failed write never reaches the caller", async () => {
    const recordPick = rs.fn(async () => {
      throw new Error("offline");
    });
    expect(() => learnPick({ recordPick }, "ws-1", "wombat", row)).not.toThrow();
    await Promise.resolve();
  });
});
