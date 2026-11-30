import type { FlagKey } from "../../lib/flags";
import type { IconName } from "../ui/icon";

export type ModuleNavItem = {
  label: string;
  iconName: IconName;
  href: string;
  module?: "notes" | "tasks" | "calendar" | "contacts" | "mindmap" | "templates" | "email" | "chat";
  /** SF-8: the tab (and so its ⌘N, capture type and route) shows only while this flag is on. */
  flag?: FlagKey;
};

/** Anchor coordinates for a floating menu attached to a chip in the top bar. */
export type MenuAnchor = { left: number; top: number };
