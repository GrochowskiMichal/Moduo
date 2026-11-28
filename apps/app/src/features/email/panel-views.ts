// Email's right-panel views (lib/panel-registry.ts, specs/mail-v3.md §10):
// Today (⌥1), Contact (⌥2) and Task (⌥3), in that order, so the ⌥ digits the
// registry derives from the menu position hold. The open one lives in the mail
// store (`panel`); `panels/side-panel.tsx` renders them.
//
// Mail v4 (specs/mail-v4.md §8, MV4-5) registers its own list under `email-v4`:
// Contact ⌥1 (opens first), Today ⌥2, Task ⌥3, Details ⌥4, Note ⌥5 ("after n").
// Today's Mail keeps its order until MV4-14 deletes it.

import { CalendarDays, CheckSquare, Contact, Link2, NotebookPen, User } from "lucide-react";

import type { PanelViewDef } from "../../lib/panel-registry";
import type { MailPanelView } from "./store/mail-store";

export const emailPanelViews: readonly (PanelViewDef & { id: MailPanelView })[] = [
  { id: "today", label: "Today", group: "about", icon: CalendarDays },
  { id: "contact", label: "Contact", group: "about", icon: Contact },
  { id: "task", label: "Task", group: "about", icon: CheckSquare },
];

export const emailV4PanelViews: readonly (PanelViewDef & { id: MailPanelView })[] = [
  { id: "contact", label: "Contact", group: "about", icon: User },
  { id: "today", label: "Today", group: "about", icon: CalendarDays },
  { id: "task", label: "Task", group: "about", icon: CheckSquare },
  { id: "details", label: "Details", group: "about", icon: Link2 },
  { id: "note", label: "Note", group: "about", icon: NotebookPen, hint: "after n" },
];
