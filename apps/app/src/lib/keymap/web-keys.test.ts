// SN-2, AC40 (display half; SN-3 binds them in the bar): on the web build New is ⌥N and
// the bar's module numbers are ⌥1–⌥7, in tooltips, the hint line's source and the ? sheet.
// A key the person changed holds on both builds (edge case "a rebound module key and the
// web"). The binding half lives with the bar (components/app/bar/web-keys.test.tsx, SN-3).

import { afterEach, describe, expect, it } from "@rstest/core";

import { shortcutLabel } from "../shortcuts";
import { TABLE_MODULES } from "./effective";
import { resetKeymapForTest, setBindings } from "./layers";
import { keyboardSheet } from "./sheet";
import { goToKeys } from "./table";

afterEach(() => resetKeymapForTest());

const sheetKey = (web: boolean, label: string) =>
  keyboardSheet({ isMac: true, web, pathname: "/tasks", modules: TABLE_MODULES, desktop: !web })
    .flatMap((g) => g.rows)
    .find((r) => r.label === label)?.keys;

describe("the web build's keys", () => {
  it("New is ⌥N and the bar's numbers are ⌥1–⌥7 on the web, ⌘ on the desktop", () => {
    expect(shortcutLabel("new-item", true, true)).toBe("⌥N");
    expect(shortcutLabel("new-item", true, false)).toBe("⌘N");
    expect(shortcutLabel("new-item", false, true)).toBe("Alt N");
    expect(shortcutLabel("palette", true, true)).toBe("⌘K");
    expect(sheetKey(true, "New item")).toEqual(["⌥N"]);

    const web = goToKeys(TABLE_MODULES, { web: true, bindings: {} });
    expect([...web.values()]).toEqual([
      "Alt+1",
      "Alt+2",
      "Alt+3",
      "Alt+4",
      "Alt+5",
      "Alt+6",
      "Alt+7",
    ]);
    expect(goToKeys(TABLE_MODULES, { bindings: {} }).get("go.tasks")).toBe("Mod+3");
  });

  it("a person's own key holds on both builds; ⌥ stands in only for defaults", () => {
    setBindings({ "new-item": ["Mod+Shift+J"], "go.tasks": ["Mod+T"] });
    expect(shortcutLabel("new-item", true, true)).toBe("⌘⇧J");
    expect(shortcutLabel("new-item", true, false)).toBe("⌘⇧J");
    expect(sheetKey(true, "New item")).toEqual(["⌘⇧J"]);
    const web = goToKeys(TABLE_MODULES, { web: true });
    expect(web.get("go.tasks")).toBe("Mod+T");
    expect(web.get("go.calendar")).toBe("Alt+4");
  });
});
