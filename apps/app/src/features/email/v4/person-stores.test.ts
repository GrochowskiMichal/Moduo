// MV4-9 fold-in: Mail v4's device stores (recent searches, grouped senders, seen today,
// Recently seen) are kept per person, so the next person to sign in on the same computer
// sees none of the previous person's. No person: nothing read, nothing written. The old key
// everyone shared is dropped on first read and never moved into anyone's scope.

import { afterEach, beforeEach, describe, expect, it } from "@rstest/core";
import { act, renderHook } from "@testing-library/react";

import { markAssigned, resetAssignedMarksForTest, useAssignedMarks } from "./assigned-marks";
import {
  groupSenderFor,
  readGroupedSenders,
  resetGroupedSendersForTest,
  ungroupFor,
} from "./grouped-senders";
import { readRecentSearches, rememberSearch } from "./recent-searches";
import { markSeen, readSeenToday } from "./seen-today";

const NOW = new Date(2025, 10, 25, 15, 0).getTime();

beforeEach(() => {
  window.localStorage.clear();
  resetGroupedSendersForTest();
});
afterEach(() => {
  window.localStorage.clear();
  resetGroupedSendersForTest();
});

const keys = () => Object.keys(window.localStorage);

describe("recent searches are per person", () => {
  it("two people on one computer don't see each other's searches", () => {
    rememberSearch("ana", "invoice");
    expect(readRecentSearches("ana")).toEqual(["invoice"]);
    expect(readRecentSearches("ben")).toEqual([]);
    rememberSearch("ben", "harbour");
    expect(readRecentSearches("ana")).toEqual(["invoice"]);
    expect(readRecentSearches("ben")).toEqual(["harbour"]);
  });

  it("with no one signed in, reads nothing and writes nothing", () => {
    rememberSearch("ana", "invoice");
    expect(readRecentSearches(null)).toEqual([]);
    const before = keys();
    rememberSearch(null, "harbour");
    expect(keys()).toEqual(before);
  });

  it("drops the old shared key without giving it to anyone", () => {
    window.localStorage.setItem("moduo:mail:recent-searches", JSON.stringify(["salary"]));
    expect(readRecentSearches("ana")).toEqual([]);
    expect(window.localStorage.getItem("moduo:mail:recent-searches")).toBeNull();
    expect(readRecentSearches("ben")).toEqual([]);
  });
});

describe("grouped senders are per person", () => {
  it("two people on one computer don't see each other's groups", () => {
    groupSenderFor("ana", "news@figma.example");
    expect(readGroupedSenders("ana").senders).toEqual(["news@figma.example"]);
    expect(readGroupedSenders("ben").senders).toEqual([]);
    groupSenderFor("ben", "deploys@vercel.example");
    expect(readGroupedSenders("ana").senders).toEqual(["news@figma.example"]);
    expect(readGroupedSenders("ben").senders).toEqual(["deploys@vercel.example"]);
    ungroupFor("ana", "news@figma.example");
    expect(readGroupedSenders("ana").senders).toEqual([]);
    expect(readGroupedSenders("ben").senders).toEqual(["deploys@vercel.example"]);
  });

  it("switching people without a reload still reads each one's own", () => {
    groupSenderFor("ana", "news@figma.example");
    // No reset in between: the module's cache must not carry Ana's groups to Ben.
    expect(readGroupedSenders("ben").senders).toEqual([]);
    expect(readGroupedSenders("ana").senders).toEqual(["news@figma.example"]);
  });

  it("with no one signed in, reads nothing and writes nothing", () => {
    groupSenderFor("ana", "news@figma.example");
    expect(readGroupedSenders(null).senders).toEqual([]);
    const before = keys();
    groupSenderFor(null, "deploys@vercel.example");
    expect(keys()).toEqual(before);
  });

  it("drops the old shared key without giving it to anyone", () => {
    window.localStorage.setItem(
      "moduo:mail:grouped-senders",
      JSON.stringify({ senders: ["news@figma.example"], domains: [] }),
    );
    expect(readGroupedSenders("ana").senders).toEqual([]);
    expect(window.localStorage.getItem("moduo:mail:grouped-senders")).toBeNull();
  });
});

describe("seen today is per person", () => {
  it("two people on one computer don't see each other's opened conversations", () => {
    markSeen("ana", "v4:t1", NOW);
    expect([...readSeenToday("ana", NOW)]).toEqual(["v4:t1"]);
    expect([...readSeenToday("ben", NOW)]).toEqual([]);
    markSeen("ben", "v4:t2", NOW);
    expect([...readSeenToday("ana", NOW)]).toEqual(["v4:t1"]);
    expect([...readSeenToday("ben", NOW)]).toEqual(["v4:t2"]);
  });

  it("with no one signed in, reads nothing and writes nothing", () => {
    markSeen("ana", "v4:t1", NOW);
    expect(readSeenToday(null, NOW).size).toBe(0);
    const before = keys();
    markSeen(null, "v4:t2", NOW);
    expect(keys()).toEqual(before);
  });

  it("drops the old shared key without giving it to anyone", () => {
    window.localStorage.setItem(
      "moduo:mail:seen-today",
      JSON.stringify({ day: new Date(NOW).toDateString(), ids: ["v4:t1"] }),
    );
    expect(readSeenToday("ana", NOW).size).toBe(0);
    expect(window.localStorage.getItem("moduo:mail:seen-today")).toBeNull();
  });
});

describe("Assigned to marks are per person", () => {
  it("the next person to sign in sees none of the previous person's marks", () => {
    resetAssignedMarksForTest();
    const ana = renderHook(() => useAssignedMarks("u-ana"));
    const tom = renderHook(() => useAssignedMarks("u-tom"));
    act(() => markAssigned("u-ana", "t1", "Tomasz"));
    expect(ana.result.current).toEqual({ t1: "Tomasz" });
    expect(tom.result.current).toEqual({});
    act(() => markAssigned("u-tom", "t2", "Ola"));
    expect(tom.result.current).toEqual({ t2: "Ola" });
    expect(ana.result.current).toEqual({});
    resetAssignedMarksForTest();
  });
});

describe("Assigned to marks are per workspace (P18)", () => {
  it("the same thread id in another workspace says nothing", () => {
    resetAssignedMarksForTest();
    const here = renderHook(() => useAssignedMarks("u-ana", "ws-1"));
    const there = renderHook(() => useAssignedMarks("u-ana", "ws-2"));
    act(() => markAssigned("u-ana", "t1", "Tomasz", "ws-1"));
    expect(here.result.current).toEqual({ t1: "Tomasz" });
    expect(there.result.current).toEqual({});
    resetAssignedMarksForTest();
  });
});
