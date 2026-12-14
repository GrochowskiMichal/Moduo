// The top bar's right group (dock and island DI3.1 to DI3.3, LC-3): New,
// Search, Report a bug, the bell, you. The top bar is where you go and what you
// start; what's going on (sync, Focus, Soundspace, meetings, agents) is Live, in
// the bottom bar's centre. Help is a submenu of your menu. #5 (⌘K and ⌘N) owns
// what New and Search open and their keys.

import { Plus, Search } from "lucide-react";

import type { ChatTab } from "../../features/chat/shell/chat-tab";
import { formatShortcut, SHORTCUTS } from "../../lib/shortcuts";
import { NotificationCenter } from "../notification-center";
import { useHiddenBottomBarTools } from "./bottom-bar-mode";
import { dispatchCreateNew } from "./create-events";
import { dispatchOpenPalette } from "./global-command-palette";
import { ReportBugButton } from "./help-menu";
import { NoticeDeliveries } from "./notice-deliveries";
import { requestModuleSearch, useModuleSearchOn } from "./search-events";
import { StatusMenu, type StatusMenuProps } from "./status-menu";
import { TimeRegionPrompt } from "./time-region-prompt";
import { TopBarButton } from "./top-bar-button";

const newItemShortcut = SHORTCUTS.find((s) => s.id === "new-item");
const paletteShortcut = SHORTCUTS.find((s) => s.id === "palette");

/** New (+): a new item in the module you're in. Mail on the web hides it. */
export function NewButton() {
  const hidden = useHiddenBottomBarTools();
  if (hidden.has("create")) return null;
  return (
    <TopBarButton
      icon={Plus}
      label="Create new"
      hint={newItemShortcut ? formatShortcut(newItemShortcut) : undefined}
      onClick={() => dispatchCreateNew()}
    />
  );
}

/** Search: the module's own search when it has one (Chat), else ⌘K. */
export function SearchButton() {
  const hidden = useHiddenBottomBarTools();
  // Pressed while the module's own search is open (Mail v4 §11, call 147 a).
  const on = useModuleSearchOn();
  if (hidden.has("search")) return null;
  return (
    <TopBarButton
      icon={Search}
      label="Search"
      on={on}
      hint={paletteShortcut ? formatShortcut(paletteShortcut) : undefined}
      onClick={() => {
        if (!requestModuleSearch()) dispatchOpenPalette();
      }}
    />
  );
}

export function TopBarRight({
  chat,
  ...status
}: StatusMenuProps & {
  /** The chat tab, for chat notices (CV-3). */
  chat?: Pick<ChatTab, "enabled" | "conversationKind">;
}) {
  return (
    <>
      <NewButton />
      <SearchButton />
      <ReportBugButton />
      <NotificationCenter />
      <NoticeDeliveries chat={chat} />
      {/* Asks once when this device is in another time zone (TV-D14). */}
      <TimeRegionPrompt />
      {/* Your status and saved ones, Do not disturb, Help, then Settings (CV-17, §15, LC-3). */}
      <StatusMenu {...status} />
    </>
  );
}
