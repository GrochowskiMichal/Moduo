// CREW-7 (specs/anw-crew.md AC14): the Board's "At work" rows from anw_board's
// JSON carry the agent's face, colour, its person's first name and what it's
// doing; a face or colour outside the set reads null (the avatar falls back).

import { describe, expect, it } from "@rstest/core";

import { boardFromJson } from "./runtime.web.anw";

describe("boardFromJson: agents at work (AC14)", () => {
  it("maps face, colour, person, working and activity", () => {
    const board = boardFromJson({
      channel_id: "c1",
      dis: [
        {
          id: "k1",
          principal_id: "u1",
          name: "Kestrel",
          face: "f3",
          color: "amber",
          person: "Mike",
          working: true,
          activity: "Writing the second draft",
          available_now: false,
        },
        {
          id: "a1",
          principal_id: "u2",
          name: "Atlas",
          face: "f99",
          color: "chartreuse",
          person: null,
          working: false,
          activity: null,
          available_now: true,
        },
        // An older server: none of the crew keys.
        { id: "o1", principal_id: "u3", name: "Mike's agent", available_now: false },
      ],
    });
    expect(board.dis).toEqual([
      {
        id: "k1",
        principalId: "u1",
        name: "Kestrel",
        face: "f3",
        color: "amber",
        person: "Mike",
        working: true,
        activity: "Writing the second draft",
        availableNow: false,
      },
      {
        id: "a1",
        principalId: "u2",
        name: "Atlas",
        face: null,
        color: null,
        person: null,
        working: false,
        activity: null,
        availableNow: true,
      },
      {
        id: "o1",
        principalId: "u3",
        name: "Mike's agent",
        face: null,
        color: null,
        person: null,
        working: false,
        activity: null,
        availableNow: false,
      },
    ]);
  });

  it("an empty activity reads null", () => {
    const board = boardFromJson({
      dis: [{ id: "k1", principal_id: "u1", name: "Kestrel", working: true, activity: "  " }],
    });
    expect(board.dis[0]?.activity).toBeNull();
    expect(board.dis[0]?.working).toBe(true);
  });
});
