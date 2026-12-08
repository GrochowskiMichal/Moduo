import { describe, expect, it } from "@rstest/core";

import { followUpClearedByReply, readFollowUp } from "./followup";

const self = ["me@fastmail.com", "me@gmail.com"];
const sent = { id: "m1", fromEmail: "me@fastmail.com", arrivedAtMs: 1_000, outgoing: true };

describe("followUpClearedByReply", () => {
  it("clears when a counterpart reply arrives after the follow-up was armed", () => {
    expect(
      followUpClearedByReply({
        messages: [sent, { id: "m2", fromEmail: "boss@corp.com", arrivedAtMs: 2_000 }],
        selfAddresses: self,
        armedAtMs: 1_500,
      }),
    ).toBe(true);
  });

  it("does NOT clear on a self-reply (AC7 edge case)", () => {
    expect(
      followUpClearedByReply({
        messages: [sent, { id: "m2", fromEmail: "me@gmail.com", arrivedAtMs: 3_000 }],
        selfAddresses: self,
        armedAtMs: 1_500,
      }),
    ).toBe(false);
  });

  it("does NOT clear on your own outgoing mail from an alias", () => {
    expect(
      followUpClearedByReply({
        messages: [{ id: "m2", fromEmail: "team@corp.me", arrivedAtMs: 3_000, outgoing: true }],
        selfAddresses: self,
        armedAtMs: 1_500,
      }),
    ).toBe(false);
  });

  it("ignores a counterpart message that ARRIVED before the arm time", () => {
    expect(
      followUpClearedByReply({
        messages: [{ id: "m2", fromEmail: "boss@corp.com", arrivedAtMs: 500 }],
        selfAddresses: self,
        armedAtMs: 1_500,
      }),
    ).toBe(false);
  });

  it("ignores a message already in the thread when armed (the baseline)", () => {
    expect(
      followUpClearedByReply({
        messages: [{ id: "m2", fromEmail: "boss@corp.com", arrivedAtMs: 2_500 }],
        selfAddresses: self,
        armedAtMs: 1_500,
        baseline: ["m1", "m2"],
      }),
    ).toBe(false);
  });

  it("a message with no known arrival time never counts", () => {
    expect(
      followUpClearedByReply({
        messages: [{ id: "m2", fromEmail: "boss@corp.com", arrivedAtMs: null }],
        selfAddresses: self,
        armedAtMs: 1_500,
      }),
    ).toBe(false);
  });

  it("with no arm time, any arrived counterpart message outside the baseline clears", () => {
    expect(
      followUpClearedByReply({
        messages: [{ id: "m2", fromEmail: "boss@corp.com", arrivedAtMs: 500 }],
        selfAddresses: self,
        armedAtMs: null,
      }),
    ).toBe(true);
  });

  it("matches self addresses case-insensitively", () => {
    expect(
      followUpClearedByReply({
        messages: [{ id: "m2", fromEmail: "ME@Gmail.com", arrivedAtMs: 3_000 }],
        selfAddresses: self,
        armedAtMs: 1_500,
      }),
    ).toBe(false);
  });

  it("no messages → not cleared", () => {
    expect(followUpClearedByReply({ messages: [], selfAddresses: self, armedAtMs: null })).toBe(
      false,
    );
  });

  it("a self-reply and a NEWER counterpart reply → cleared", () => {
    expect(
      followUpClearedByReply({
        messages: [
          { id: "m2", fromEmail: "me@gmail.com", arrivedAtMs: 2_000 },
          { id: "m3", fromEmail: "boss@corp.com", arrivedAtMs: 4_000 },
        ],
        selfAddresses: self,
        armedAtMs: 1_500,
        baseline: ["m1"],
      }),
    ).toBe(true);
  });
});

describe("readFollowUp", () => {
  it("reads the new shape with its baseline", () => {
    expect(readFollowUp('{"dueMs":5000,"armedAtMs":2000,"baseline":["m1"]}')).toEqual({
      dueMs: 5_000,
      armedAtMs: 2_000,
      baseline: ["m1"],
    });
  });

  it("still reads the old shape, with an empty baseline", () => {
    expect(readFollowUp('{"dueMs":5000,"armedAtMs":2000}')).toEqual({
      dueMs: 5_000,
      armedAtMs: 2_000,
      baseline: [],
    });
  });

  it("an unreadable value reads as null", () => {
    expect(readFollowUp('{"dueMs":5000}')).toBeNull();
    expect(readFollowUp("not json")).toBeNull();
    expect(readFollowUp('{"dueMs":5000,"armedAtMs":2000,"baseline":[1]}')).toBeNull();
  });
});
