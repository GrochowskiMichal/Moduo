// TV-U14 · the kept capture draft: one person, one workspace, ids only, and
// gone when someone signs out on the device or the account is deleted.

import { afterEach, describe, expect, it } from "@rstest/core";

import {
  type CaptureDraft,
  EMPTY_FIELDS,
  forgetCaptureDrafts,
  goneDestination,
  loadDraft,
  restoredWords,
  sameOpenRestored,
  saveDraft,
  startDestination,
} from "./capture-draft";

const SECRET = "Acquire Northwind quietly";

const draft = (over: Partial<CaptureDraft> = {}): CaptureDraft => ({
  segments: [
    { text: "Call " },
    { token: { kind: "thing", ref: { type: "task", id: "t-secret" }, label: SECRET } },
    { text: " with " },
    { token: { kind: "person", userId: "u-sam", label: "Sam Ortiz" } },
    { token: { kind: "team", teamId: "team-1", label: "Design", letters: "DS" } },
    { token: { kind: "tag", tagId: "tag-1", label: "client", color: "blue" } },
    { token: { kind: "tag", tagId: null, label: "brand-new", color: null } },
    { token: { kind: "due", day: "2026-10-14", label: "Oct 14" } },
  ],
  keep: ["Monday"],
  description: "My own words",
  subtasks: ["Book a room"],
  fields: { ...EMPTY_FIELDS, tags: [{ id: "tag-2", name: "Private tag name" }] },
  ...over,
});

afterEach(() => window.localStorage.clear());

describe("the capture draft", () => {
  it("keeps the description's @-mentioned people, each once, with the words the menu wrote (call #15)", () => {
    const sam = { id: "u-sam", label: "Sam Ortiz" };
    // Someone without a name is mentioned by their email: those are the words in the text.
    const nameless = { id: "u-new", label: "new@example.com" };
    saveDraft(
      "u1",
      "w1",
      draft({ description: "Ask @Sam Ortiz and @new@example.com", mentions: [sam, sam, nameless] }),
    );
    expect(loadDraft("u1", "w1")?.mentions).toEqual([sam, nameless]);
  });

  it("reads an older draft's id-only mentions", () => {
    window.localStorage.setItem(
      "moduo:capture-draft:task:u1:w1",
      JSON.stringify({ ...draft({ description: "Ask @Sam Ortiz" }), mentions: ["u-sam", 7, null] }),
    );
    expect(loadDraft("u1", "w1")?.mentions).toEqual([{ id: "u-sam", label: null }]);
  });

  it("never keeps the status a group's + opened it with", () => {
    saveDraft("u1", "w1", draft({ fields: { ...EMPTY_FIELDS, status: "wont_do" } }));
    expect(loadDraft("u1", "w1")?.fields.status).toBeNull();
  });

  it("never keeps date phrases kept as words: they're read afresh when it comes back", () => {
    saveDraft("u1", "w1", draft());
    expect(loadDraft("u1", "w1")?.keep).toEqual([]);
    // A draft stored before this still heals on load.
    const key = Object.keys(window.localStorage)[0];
    const stored = JSON.parse(window.localStorage.getItem(key) ?? "{}");
    window.localStorage.setItem(key, JSON.stringify({ ...stored, keep: ["Monday"] }));
    expect(loadDraft("u1", "w1")?.keep).toEqual([]);
  });

  it("belongs to one person in one workspace", () => {
    saveDraft("u1", "w1", draft());
    expect(loadDraft("u1", "w1")?.description).toBe("My own words");
    // A second person on this device never sees it, nor does the same person elsewhere.
    expect(loadDraft("u2", "w1")).toBeNull();
    expect(loadDraft("u1", "w2")).toBeNull();
  });

  it("keeps ids and the person's own words, never a linked item's or anyone's name", () => {
    saveDraft("u1", "w1", draft());
    const raw = Object.keys(window.localStorage)
      .map((k) => window.localStorage.getItem(k) ?? "")
      .join("");
    expect(raw).not.toContain(SECRET);
    expect(raw).not.toContain("Sam Ortiz");
    expect(raw).not.toContain("Design");
    expect(raw).not.toContain("client");
    expect(raw).not.toContain("Private tag name");
    // A new tag is the person's own word; dates are their settings.
    expect(raw).toContain("brand-new");
    expect(raw).toContain("2026-10-14");
    const back = loadDraft("u1", "w1");
    expect(back?.segments[1]).toEqual({
      token: { kind: "thing", ref: { type: "task", id: "t-secret" }, label: "" },
    });
  });

  it("is gone after a sign-out on this device (every person's)", () => {
    saveDraft("u1", "w1", draft());
    saveDraft("u2", "w1", draft());
    window.localStorage.setItem("unrelated", "stays");
    forgetCaptureDrafts();
    expect(loadDraft("u1", "w1")).toBeNull();
    expect(loadDraft("u2", "w1")).toBeNull();
    expect(window.localStorage.getItem("unrelated")).toBe("stays");
  });

  it("a refused capture is kept apart, ids only, and goes on sign-out like the draft", () => {
    saveDraft("u1", "w1", draft({ pasted: "Line one\nLine two" }), "refused");
    expect(loadDraft("u1", "w1")).toBeNull();
    const kept = loadDraft("u1", "w1", "refused");
    expect(kept?.pasted).toBe("Line one\nLine two");
    const raw = Object.keys(window.localStorage)
      .map((k) => window.localStorage.getItem(k) ?? "")
      .join("");
    expect(raw).not.toContain(SECRET);
    expect(loadDraft("u2", "w1", "refused")).toBeNull();
    forgetCaptureDrafts();
    expect(loadDraft("u1", "w1", "refused")).toBeNull();
  });

  it("a deleted account's drafts go, and only theirs", () => {
    saveDraft("u1", "w1", draft());
    saveDraft("u2", "w1", draft());
    forgetCaptureDrafts("u1");
    expect(loadDraft("u1", "w1")).toBeNull();
    expect(loadDraft("u2", "w1")).not.toBeNull();
  });

  it("an empty capture keeps nothing", () => {
    saveDraft("u1", "w1", draft());
    saveDraft("u1", "w1", {
      segments: [],
      keep: [],
      description: "",
      subtasks: [],
      fields: EMPTY_FIELDS,
    });
    expect(loadDraft("u1", "w1")).toBeNull();
  });
});

describe("where a capture starts (SN-8)", () => {
  const kept = { projectId: "p-acme", sectionId: null };
  const here = { destination: { projectId: "p-here", sectionId: null } };

  it("the bar's New brings a kept draft back where it was going", () => {
    expect(startDestination(true, here, kept)).toEqual(kept);
  });

  it("the old dialog and the Inbox start here, as before (⌘⇧K → your Inbox)", () => {
    expect(startDestination(false, here, kept)).toEqual({ projectId: "p-here", sectionId: null });
    expect(startDestination(false, null, kept)).toEqual({ projectId: null, sectionId: null });
    expect(startDestination(true, { ...here, inbox: true }, kept).projectId).toBe("p-here");
  });

  it("a project gone from view lands here; one still there, or the old dialog, stays", () => {
    const projects = [{ id: "p-here" }];
    expect(goneDestination(true, projects, kept, here)).toEqual({
      projectId: "p-here",
      sectionId: null,
    });
    expect(goneDestination(true, [{ id: "p-acme" }], kept, here)).toBeNull();
    expect(goneDestination(false, projects, kept, here)).toBeNull();
  });
});

describe("Draft restored, once per open (SN-8)", () => {
  it("in the bar, a later mount of the same open doesn't call its own save restored", () => {
    const open = { openToken: {} };
    expect(sameOpenRestored(true, open, false)).toBe(false);
    // Another type of the same open shares its token.
    expect(sameOpenRestored(true, { openToken: open.openToken }, true)).toBe(false);
  });

  it("a draft the first mount restored stays restored", () => {
    const open = { openToken: {} };
    expect(sameOpenRestored(true, open, true)).toBe(true);
    expect(sameOpenRestored(true, open, true)).toBe(true);
  });

  it("the old dialog is unchanged: a type switch and back still says Draft restored", () => {
    const open = { openToken: {} };
    expect(sameOpenRestored(false, open, false)).toBe(false);
    expect(sameOpenRestored(false, open, true)).toBe(true);
    expect(sameOpenRestored(true, null, true)).toBe(true);
  });

  it("the bar's copy has no middle dot; the dialog keeps its own", () => {
    expect(restoredWords(true)).not.toContain("·");
    expect(restoredWords(false)).toContain("·");
  });
});
