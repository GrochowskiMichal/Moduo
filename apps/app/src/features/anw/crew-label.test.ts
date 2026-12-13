// CREW-3 (specs/anw-crew.md AC7, C5): an agent reads "Kestrel · Mike", the
// short form "Kestrel" where the person is already named, and a removed or
// unknown agent keeps the label stored with the row.
import { describe, expect, it } from "@rstest/core";

import type { DelegatedIdentity } from "../../lib/runtime.types.anw";
import { crewLabel, crewLabelParts, makeCrew } from "./crew-label";

function di(over: Partial<DelegatedIdentity>): DelegatedIdentity {
  return {
    id: "d1",
    workspaceId: "w1",
    principalId: "u-mike",
    name: "Kestrel",
    color: "teal",
    face: "f3",
    role: null,
    model: "auto",
    effort: "auto",
    mandate: {} as DelegatedIdentity["mandate"],
    state: "active",
    requestsFromOthers: "off" as DelegatedIdentity["requestsFromOthers"],
    handsOff: false,
    createdAt: "2026-12-13T00:00:00Z",
    updatedAt: "2026-12-13T00:00:00Z",
    revokedAt: null,
    ...over,
  };
}

const NAMES: Record<string, string> = { "u-mike": "Mike Grochowski", "u-maciej": "Maciej" };
const crew = makeCrew(
  [
    di({}),
    di({ id: "d2", name: "Wren", principalId: "u-maciej", color: null, face: "f7" }),
    di({ id: "d3", name: "Gone", state: "revoked", revokedAt: "2026-12-13T01:00:00Z" }),
    di({ id: "d4", name: "Orphan", principalId: "u-left" }),
  ],
  (id) => NAMES[id] ?? null,
);

describe("crewLabel (Name · Person)", () => {
  it('reads "Kestrel · Mike", the person by first name', () => {
    expect(crewLabel(crew, "d1", "Kestrel")).toBe("Kestrel · Mike");
    expect(crewLabel(crew, "d2", "Wren")).toBe("Wren · Maciej");
  });

  it("the short form where the person is already named", () => {
    expect(crewLabel(crew, "d1", "Kestrel", { short: true })).toBe("Kestrel");
  });

  it("uses the agent's live name over the one stored with the row (a rename)", () => {
    expect(crewLabel(crew, "d1", "Old name")).toBe("Kestrel · Mike");
  });

  it("a removed or unknown agent keeps its stored label, without a person", () => {
    expect(crewLabel(crew, "d3", "Gone")).toBe("Gone");
    expect(crewLabel(crew, "nope", "D.I. Mike")).toBe("D.I. Mike");
    expect(crewLabel(crew, null, "Kestrel")).toBe("Kestrel");
    expect(crewLabel(null, "d1", "Kestrel")).toBe("Kestrel");
  });

  it("falls back when nothing is stored", () => {
    expect(crewLabel(crew, "nope", null)).toBe("An agent");
    expect(crewLabel(crew, "nope", "  ", { fallback: "A D.I." })).toBe("A D.I.");
  });

  it("drops the person it can't name", () => {
    expect(crewLabel(crew, "d4", "Orphan")).toBe("Orphan");
  });

  it("splits into the name and the muted person", () => {
    expect(crewLabelParts(crew, "d1", "x")).toEqual({ name: "Kestrel", person: "Mike" });
    expect(crewLabelParts(crew, "nope", "Kestrel")).toEqual({ name: "Kestrel", person: null });
  });
});

describe("makeCrew", () => {
  it("maps a live agent's id to its face, colour and person", () => {
    expect(crew.agent("d1")).toEqual({
      id: "d1",
      name: "Kestrel",
      face: "f3",
      color: "teal",
      personId: "u-mike",
      person: "Mike",
    });
    expect(crew.agent("d2")?.color).toBeNull();
  });

  it("knows no revoked agent and no missing id", () => {
    expect(crew.agent("d3")).toBeUndefined();
    expect(crew.agent(null)).toBeUndefined();
    expect(crew.agent(undefined)).toBeUndefined();
  });
});
