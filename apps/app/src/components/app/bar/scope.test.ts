import { describe, expect, it } from "@rstest/core";

import { baseModulesNavItems } from "../app-chrome-constants";
import {
  barHere,
  barTabs,
  chipOfScope,
  findTabLabel,
  newTabLabel,
  scopeOfChip,
  tabForNumber,
  tabNamed,
} from "./scope";

const tabs = barTabs(baseModulesNavItems, []);

describe("here per module and scoped Home page", () => {
  it("searches the module you're in and makes its main type; Home is everything and Inbox", () => {
    expect(barHere("/", tabs)).toEqual({ findScope: "home", newScope: "home" });
    expect(barHere("/tasks", tabs)).toEqual({ findScope: "tasks", newScope: "tasks" });
    expect(barHere("/notes/abc", tabs).findScope).toBe("notes");
    expect(barHere("/calendar", tabs).findScope).toBe("calendar");
    expect(barHere("/email", tabs).findScope).toBe("email");
    expect(barHere("/contacts", tabs).findScope).toBe("contacts");
    expect(barHere("/chat", tabs).findScope).toBe("chat");
    expect(barHere("/settings", tabs).findScope).toBe("home");
  });

  it("a module you can't use falls back to Home", () => {
    const noChat = barTabs(
      baseModulesNavItems.filter((t) => t.module !== "chat"),
      [],
    );
    expect(barHere("/chat", noChat)).toEqual({ findScope: "home", newScope: "home" });
  });

  it("a hidden tab keeps its number; a module you can't use gives its number to the next", () => {
    const hidden = barTabs(baseModulesNavItems, ["contacts"]);
    expect(tabForNumber(hidden, 6)).toMatchObject({ id: "contacts", hidden: true });
    const noNotes = barTabs(
      baseModulesNavItems.filter((t) => t.module !== "notes"),
      [],
    );
    expect(tabForNumber(noNotes, 2)?.id).toBe("tasks");
    expect(tabForNumber(noNotes, 7)).toBeNull();
  });

  it("names: Everywhere and Inbox for Home, the main type in New, name + Tab finds a tab", () => {
    const home = tabForNumber(tabs, 1);
    const cal = tabForNumber(tabs, 4);
    if (!home || !cal) throw new Error("tabs");
    expect(findTabLabel(home)).toBe("Everywhere");
    expect(newTabLabel(home)).toBe("Inbox");
    expect(newTabLabel(cal)).toBe("Event");
    expect(tabNamed(tabs, " Tasks ")?.id).toBe("tasks");
    expect(tabNamed(tabs, "everywhere")?.id).toBe("home");
    expect(tabNamed(tabs, "task")).toBeNull();
  });

  it("maps scopes to the palette's search types and back", () => {
    expect(chipOfScope("calendar")).toBe("events");
    expect(chipOfScope("home")).toBe("all");
    expect(scopeOfChip("email")).toBe("email");
    expect(scopeOfChip("events")).toBe("calendar");
    expect(scopeOfChip("all")).toBe("home");
  });
});
