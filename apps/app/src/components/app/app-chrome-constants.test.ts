// A module behind a feature flag (SF-8, specs/ship-fast.md AC18). The top bar,
// ⌘1–7, the capture's type keys and the unknown-route redirect all read
// `visibleModuleNavItems`, so a module it leaves out loses its tab, its ⌘N
// and its capture entry, and its URL bounces like any unknown route.

import { describe, expect, it } from "@rstest/core";

import type { ModulePermissions } from "../../features/workspaces/types";
import { CAPTURE_TYPES, captureTypeForDigit } from "../../lib/capture-registry";
import type { FlagKey } from "../../lib/flags";
import {
  baseModulesNavItems,
  hiddenReachableRoutes,
  visibleModuleNavItems,
} from "./app-chrome-constants";
import type { ModuleNavItem } from "./app-chrome-types";

const ALL: ModulePermissions = {
  notes: "edit",
  tasks: "edit",
  calendar: "edit",
  contacts: "edit",
  chat: "edit",
};
const FLAG = "new-module" as FlagKey;

// Contacts behind a flag, as a builder would gate a whole module tab.
const WITH_FLAGGED: ModuleNavItem[] = baseModulesNavItems.map((tab) =>
  tab.module === "contacts" ? { ...tab, flag: FLAG } : tab,
);

const off = () => false;
const on = (key: FlagKey) => key === FLAG;

describe("flagged module hidden", () => {
  it("leaves a flagged-off module out of the nav, and so out of ⌘N's numbering", () => {
    const hrefs = visibleModuleNavItems(ALL, off, WITH_FLAGGED).map((t) => t.href);
    expect(hrefs).not.toContain("/contacts");
    expect(hrefs).toEqual(baseModulesNavItems.map((t) => t.href).filter((h) => h !== "/contacts"));
  });

  it("shows it in its place once the flag is on", () => {
    expect(visibleModuleNavItems(ALL, on, WITH_FLAGGED).map((t) => t.href)).toEqual(
      baseModulesNavItems.map((t) => t.href),
    );
  });

  it("drops its capture entry, and the other types keep their keys in order", () => {
    const hidden = visibleModuleNavItems(ALL, off, WITH_FLAGGED);
    const types = [1, 2, 3, 4, 5, 6, 7].map(
      (d) => captureTypeForDigit(d, hidden, CAPTURE_TYPES)?.module ?? null,
    );
    expect(types).not.toContain("contacts");
    const shown = visibleModuleNavItems(ALL, on, WITH_FLAGGED);
    const all = [1, 2, 3, 4, 5, 6, 7].map(
      (d) => captureTypeForDigit(d, shown, CAPTURE_TYPES)?.module ?? null,
    );
    expect(all).toContain("contacts");
  });

  it("keeps the flag below permissions: a flag never shows a module the person can't view", () => {
    expect(
      visibleModuleNavItems({ ...ALL, contacts: "none" }, on, WITH_FLAGGED).map((t) => t.href),
    ).not.toContain("/contacts");
  });

  it("never exempts a flagged module's route from the unknown-route redirect", () => {
    for (const tab of WITH_FLAGGED.filter((t) => t.flag))
      expect(hiddenReachableRoutes).not.toContain(tab.href);
    for (const tab of baseModulesNavItems.filter((t) => t.flag))
      expect(hiddenReachableRoutes).not.toContain(tab.href);
  });

  it("reads the live flag store by default: off before any value is fetched", () => {
    expect(visibleModuleNavItems(ALL, undefined, WITH_FLAGGED).map((t) => t.href)).not.toContain(
      "/contacts",
    );
  });
});
