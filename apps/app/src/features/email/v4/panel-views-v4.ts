// Mail v4's right-panel views (specs/mail-v4.md §8, MV4-5): Contact ⌥1 (opens first),
// Today ⌥2, Task ⌥3, Details ⌥4, Note ⌥5 ("after n"). The card hands this list to
// RightPanel (`viewDefs`), so it lives in Mail's lazy chunk, not the first load; MV4-14
// moves it into `panel-views.ts` when today's list goes.

import { CalendarDays, CheckSquare, Link2, NotebookPen, User } from "lucide-react";

import type { PanelViewDef } from "../../../lib/panel-registry";
import type { MailPanelView } from "../store/mail-store";

export const emailV4PanelViews: readonly (PanelViewDef & { id: MailPanelView })[] = [
  { id: "contact", label: "Contact", group: "about", icon: User },
  { id: "today", label: "Today", group: "about", icon: CalendarDays },
  { id: "task", label: "Task", group: "about", icon: CheckSquare },
  { id: "details", label: "Details", group: "about", icon: Link2 },
  { id: "note", label: "Note", group: "about", icon: NotebookPen, hint: "after n" },
];
