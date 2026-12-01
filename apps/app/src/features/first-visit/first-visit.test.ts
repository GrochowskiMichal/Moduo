// AO-10 · AC17: the first-visit modal opens once per person per module, only
// when the module is opened on purpose (its tab or ⌘ number), closes for good
// with Skip or Esc, and Help → "Show me around" reopens it.

import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, renderHook } from "@testing-library/react";

import {
  currentPreferences,
  DEFAULT_PREFERENCES,
  mergeFirstVisitForward,
  sanitizePreferences,
  updatePreferences,
} from "../../lib/preferences";
import { setDomainReconciledForTest } from "../../lib/prefs-sync";
import {
  dropOpenIntentUnless,
  firstVisitDecision,
  firstVisitSeenAt,
  hasOpenIntent,
  markFirstVisitSeen,
  moduleForPath,
  noteOpenedOnPurpose,
  noteOpenedOnPurposeAt,
  requestShowMeAround,
  resetFirstVisitForTests,
} from "./first-visit";
import { firstVisitEntry, MAX_HIGHLIGHTS, offersShowMeAround } from "./registry";
import { useFirstVisit } from "./use-first-visit";

const ME = "user-me";

beforeEach(() => {
  localStorage.clear();
  resetFirstVisitForTests();
  updatePreferences({
    firstVisit: {},
    tasksOnboarding: { ...DEFAULT_PREFERENCES.tasksOnboarding },
  });
  setDomainReconciledForTest("preferences", ME);
});
afterEach(cleanup);

function mount(
  module: "calendar" | "tasks" = "calendar",
  opts: Parameters<typeof useFirstVisit>[1] = { userId: ME },
) {
  return renderHook((props: Parameters<typeof useFirstVisit>[1]) => useFirstVisit(module, props), {
    initialProps: opts,
  });
}

describe("opens once, on purpose", () => {
  it("opened by its tab: the modal opens, once", () => {
    noteOpenedOnPurpose("calendar");
    const first = mount();
    expect(first.result.current.open).toBe(true);
    // Seen the moment it shows, on the synced preferences.
    expect(currentPreferences().firstVisit.calendar).toBeTruthy();
    act(() => first.result.current.close());
    first.unmount();

    // The next on-purpose open finds it seen.
    noteOpenedOnPurpose("calendar");
    const second = mount();
    expect(second.result.current.open).toBe(false);
    // The intent was spent anyway.
    expect(hasOpenIntent("calendar")).toBe(false);
  });

  it("opened from a link, search, a notification or capture: no modal", () => {
    const { result } = mount();
    expect(result.current.open).toBe(false);
    expect(currentPreferences().firstVisit.calendar).toBeUndefined();
  });

  it("a tab press for another module never opens this one", () => {
    noteOpenedOnPurpose("tasks");
    const { result } = mount("calendar");
    expect(result.current.open).toBe(false);
    expect(hasOpenIntent("tasks")).toBe(true);
  });

  it("an intent lapses once the address shows another module: tab, away, link back → none", () => {
    noteOpenedOnPurpose("calendar");
    // The tab press never landed; the person went to Notes, then followed a link.
    dropOpenIntentUnless("notes");
    const { result } = mount();
    expect(result.current.open).toBe(false);
  });

  it("the tab pressed while the module is already open (arrived by link) opens it then", () => {
    const { result } = mount();
    expect(result.current.open).toBe(false);
    act(() => noteOpenedOnPurpose("calendar"));
    expect(result.current.open).toBe(true);
  });

  it("waits for the person's preferences, then decides", () => {
    setDomainReconciledForTest("preferences", null);
    noteOpenedOnPurpose("calendar");
    const { result } = mount();
    expect(result.current.open).toBe(false);
    expect(hasOpenIntent("calendar")).toBe(true);
    act(() => setDomainReconciledForTest("preferences", ME));
    expect(result.current.open).toBe(true);
  });

  it("waits for the module's own facts, and skips someone who already knows it", () => {
    noteOpenedOnPurpose("tasks");
    const view = mount("tasks", { userId: ME, moduleReady: false, experienced: true });
    expect(view.result.current.open).toBe(false);
    expect(currentPreferences().firstVisit.tasks).toBeUndefined();
    view.rerender({ userId: ME, moduleReady: true, experienced: true });
    expect(view.result.current.open).toBe(false);
    // Marked seen quietly: no other device shows it either.
    expect(currentPreferences().firstVisit.tasks).toBeTruthy();
  });

  it("Skip or Esc writes the synced flag, for good", () => {
    noteOpenedOnPurpose("calendar");
    const { result } = mount();
    // A flag lost on the way (another device's older copy) is written again on close.
    updatePreferences({ firstVisit: {} });
    act(() => result.current.close());
    expect(result.current.open).toBe(false);
    expect(currentPreferences().firstVisit.calendar).toBeTruthy();
  });

  it("Help → Show me around reopens it, at the first highlight, seen or not", () => {
    markFirstVisitSeen("calendar");
    const { result } = mount();
    act(() => result.current.setIndex(2));
    act(() => requestShowMeAround("calendar"));
    expect(result.current.open).toBe(true);
    expect(result.current.index).toBe(0);
  });

  it("a Show me around nothing took lapses once the address leaves its module", () => {
    // Asked on a Tasks page that couldn't show it (no access), then the person moved on.
    requestShowMeAround("tasks");
    dropOpenIntentUnless("calendar");
    const { result } = mount("tasks");
    expect(result.current.open).toBe(false);
  });

  it("Help offers Show me around only in a module with content the person can use", () => {
    const all = { notes: "edit", tasks: "edit", calendar: "edit", contacts: "edit", chat: "edit" };
    expect(offersShowMeAround("tasks", all)).toBe(true);
    expect(offersShowMeAround("calendar", { ...all, calendar: "none" })).toBe(false);
    expect(offersShowMeAround("notes", all)).toBe(false);
    expect(offersShowMeAround("email", all)).toBe(false);
    expect(offersShowMeAround(null, all)).toBe(false);
  });

  it("Show me around asked before the page mounted opens on mount", () => {
    requestShowMeAround("tasks");
    const { result } = mount("tasks");
    expect(result.current.open).toBe(true);
  });

  it("the first show tells the module (Tasks seeds then), a reopen doesn't", () => {
    const onFirstShow = rs.fn();
    noteOpenedOnPurpose("calendar");
    const { result } = mount("calendar", { userId: ME, onFirstShow });
    expect(onFirstShow).toHaveBeenCalledTimes(1);
    act(() => result.current.close());
    act(() => requestShowMeAround("calendar"));
    expect(onFirstShow).toHaveBeenCalledTimes(1);
  });
});

describe("the rules", () => {
  it("decides only with the facts in", () => {
    const ready = { prefsReady: true, moduleReady: true, seen: false, experienced: false };
    expect(firstVisitDecision(ready)).toBe("show");
    expect(firstVisitDecision({ ...ready, prefsReady: false })).toBe("wait");
    expect(firstVisitDecision({ ...ready, moduleReady: false })).toBe("wait");
    // Never again once seen, even before the module's facts are in.
    expect(firstVisitDecision({ ...ready, seen: true, moduleReady: false })).toBe("none");
    expect(firstVisitDecision({ ...ready, experienced: true })).toBe("skip");
  });

  it("a tab or ⌘ number notes the module it opens; Home notes nothing", () => {
    noteOpenedOnPurposeAt("/");
    expect(hasOpenIntent("calendar")).toBe(false);
    noteOpenedOnPurposeAt("/calendar");
    expect(hasOpenIntent("calendar")).toBe(true);
  });

  it("knows each module by its address; Home and Settings have none", () => {
    expect(moduleForPath("/tasks")).toBe("tasks");
    expect(moduleForPath("/calendar")).toBe("calendar");
    expect(moduleForPath("/contacts/123")).toBe("contacts");
    expect(moduleForPath("/")).toBeNull();
    expect(moduleForPath("/settings")).toBeNull();
    expect(moduleForPath("/tasksx")).toBeNull();
  });

  it("Tasks' earlier welcome counts as its first visit, and Tasks keeps writing it", () => {
    updatePreferences({
      tasksOnboarding: {
        ...DEFAULT_PREFERENCES.tasksOnboarding,
        welcomeSeenAt: "2026-10-13T09:00:00Z",
      },
    });
    expect(firstVisitSeenAt(currentPreferences(), "tasks")).toBe("2026-10-13T09:00:00Z");
    expect(firstVisitSeenAt(currentPreferences(), "calendar")).toBeNull();

    updatePreferences({ tasksOnboarding: { ...DEFAULT_PREFERENCES.tasksOnboarding } });
    markFirstVisitSeen("tasks");
    const after = currentPreferences();
    expect(after.firstVisit.tasks).toBeTruthy();
    expect(after.tasksOnboarding.welcomeSeenAt).toBe(after.firstVisit.tasks ?? "");
  });

  it("first visits only move forward across devices; the first stamp stays", () => {
    expect(
      mergeFirstVisitForward(
        { tasks: "2026-12-01T10:00:00Z" },
        { tasks: "2026-12-01T09:00:00Z", calendar: "2026-12-01T11:00:00Z" },
      ),
    ).toEqual({ tasks: "2026-12-01T09:00:00Z", calendar: "2026-12-01T11:00:00Z" });
    // A cloud copy that never heard keeps this device's.
    expect(mergeFirstVisitForward({ calendar: "2026-12-01T11:00:00Z" }, {})).toEqual({
      calendar: "2026-12-01T11:00:00Z",
    });
  });

  it("keeps known modules and real stamps only", () => {
    const prefs = sanitizePreferences({
      firstVisit: { calendar: "2026-12-01T09:00:00Z", home: "2026-12-01T09:00:00Z", tasks: "soon" },
    });
    expect(prefs.firstVisit).toEqual({ calendar: "2026-12-01T09:00:00Z" });
    expect(sanitizePreferences({ firstVisit: "x" }).firstVisit).toEqual({});
  });

  it("at most three highlights each; Calendar's still is one", () => {
    for (const module of ["notes", "tasks", "calendar", "email", "contacts", "chat"] as const) {
      const entry = firstVisitEntry(module);
      if (!entry) continue;
      expect(entry.highlights.length).toBeGreaterThan(0);
      expect(entry.highlights.length).toBeLessThanOrEqual(MAX_HIGHLIGHTS);
    }
    expect(firstVisitEntry("tasks")?.highlights.length).toBe(3);
    expect(firstVisitEntry("calendar")?.highlights.length).toBe(1);
    expect(firstVisitEntry(null)).toBeNull();
  });
});
