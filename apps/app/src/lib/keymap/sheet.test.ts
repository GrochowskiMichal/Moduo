// SN-1: the ? sheet lists only what works where it opened (CV22-7). A page's key that
// overrides an app-wide one (Mail's ⌘N and ?) takes that key off the app-wide row.

import { describe, expect, it } from "@rstest/core";

import { keyboardSheet } from "./sheet";

const sheet = (pathname: string) =>
  keyboardSheet({
    isMac: true,
    web: false,
    pathname,
    modules: ["home", "tasks", "email"],
    desktop: true,
  });

const row = (groups: ReturnType<typeof sheet>, id: string) =>
  groups.flatMap((g) => g.rows).find((r) => r.id === id);

describe("keyboardSheet", () => {
  it("leaves off the app-wide keys the open page takes", () => {
    const email = sheet("/email");
    expect(row(email, "email.compose")?.keys).toEqual(["C", "⌘N"]);
    expect(row(email, "email.legend")?.keys).toEqual(["?"]);
    // ⌘N writes a message and ? opens Mail's legend here: New item keeps only its ⌥N.
    expect(row(email, "new-item")?.keys).toEqual(["⌥N"]);
    expect(row(email, "help")).toBeUndefined();

    const tasks = sheet("/tasks");
    expect(row(tasks, "new-item")?.keys).toEqual(["⌘N", "⌥N"]);
    expect(row(tasks, "help")?.keys).toEqual(["?"]);
  });

  it("reads Mail's shifted keys as the character they type", () => {
    const keys = sheet("/email").flatMap((g) => g.rows.flatMap((r) => r.keys));
    expect(keys.some((k) => k.includes("⇧3") || k.includes("⇧2"))).toBe(false);
  });
});
