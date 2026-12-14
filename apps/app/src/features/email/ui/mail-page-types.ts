// The props `MailPage` takes (moved out of `mail-page.tsx`, which re-exports them).

import type { ReactNode } from "react";

import type { MailComposeEngine } from "@/lib/runtime.types.mail-compose";

import type { MailSpineCommands, SpineEntity } from "../commands/spine";
import type { MailAlias } from "../compose/aliases";
import type { MailSnippet } from "../compose/snippets";
import type { MailContactDetail } from "../panels/contact-view";
import type { MailTaskDetail } from "../panels/task-view";
import type { TodayEvent } from "../panels/today-events";
import type { TodayTask } from "../panels/today-panel";
import type { MailInvite, MailPartstat } from "../reader/invite-card";
import type { MailWho } from "../reader/who-card";
import type { MailStore } from "../store/mail-store";
import type { V4ComposeProps } from "../v4/use-v4-page-composer";

export type MailLinkPickerArgs = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (target: SpineEntity) => void;
  /** What the thread already links to: those rows read "Linked" and toggle an unlink. */
  linked?: readonly SpineEntity[];
  onUnlink?: (target: SpineEntity) => void;
  /** The panel's "Link to {project}" (call 169): first in the list, so ↵ takes it. */
  suggested?: SpineEntity | null;
};

export type MailPageProps = {
  store?: MailStore;
  /** The compose port; defaults to the runtime's (desktop) when present. */
  compose?: MailComposeEngine | null;
  initialThreadId?: string | null;
  onConsumeThreadDeepLink?: () => void;
  /** Spine gestures (t, l, n, drag, event); absent until the route wires them. */
  spine?: MailSpineCommands | null;
  /** Today's open tasks, the Today panel's drop targets. */
  todayTasks?: readonly TodayTask[];
  /** Today's calendar events, shown in the Today panel beside the tasks. */
  todayEvents?: readonly TodayEvent[];
  /** Calendar's timed events around now, for an invite's day in the v4 reader (E6);
   *  absent: unknown, so the reader claims no clash and no free time. */
  readerEvents?: readonly { title: string; startMs: number; endMs: number }[];
  /** The `l` target picker (the spine's registry search). */
  renderLinkPicker?: (args: MailLinkPickerArgs) => ReactNode;
  aliases?: MailAlias[];
  snippets?: MailSnippet[];
  /** Custom inbox tabs from Settings, in position order, at most three (AC2); `domains`
   *  lets "Why is this in {Tab}?" name the domain a tab collects. */
  customTabs?: readonly { id: string; label: string; domains?: readonly string[] }[];
  /** Rules from Settings by item id, named for "Why is this in {Tab}?" (MV-9). */
  rules?: readonly { id: string; label: string }[];
  /** Priority people from Settings (item id, lower-case address), for ⋯ → Mark Priority. */
  priorityPeople?: readonly { id: string; address: string }[];
  /** Sync now for one account (Retry now, AC5); defaults to the runtime's. */
  syncAccount?: (accountId: string) => Promise<unknown> | void;
  /** Contacts for autocomplete and "Add as contact" (lower-case addresses). */
  contacts?: { name: string; email: string }[];
  onAddContact?: (email: string, name: string) => void;
  /** The reader's who-card: what Moduo knows about a sender address (MV-8). */
  whoFor?: (address: string) => Promise<MailWho | null>;
  /** The side panel's Contact view: the open tasks, notes and meetings with a contact. */
  contactDetailFor?: (address: string) => Promise<MailContactDetail | null>;
  /** "Link to {project}" for mail from a sender's domain (call 169); absent: never. */
  suggestProjectFor?: (address: string) => { id: string; label: string } | null;
  /** The side panel's Task view: a linked task's status, due date, project and notes. */
  taskFor?: (taskId: string) => MailTaskDetail | null;
  /** Renames a task (the title `t` opens editable, specs/mail-improve.md AC13). */
  onRenameTask?: (taskId: string, title: string) => void;
  /** An invite's parsed event; absent means the card isn't shown. */
  loadInvite?: (messageId: string) => Promise<MailInvite | null>;
  onRsvp?: (messageId: string, status: MailPartstat) => Promise<void> | void;
  now?: () => number;
  /** Mail v4's frame (MV4-1, `moduo:mail:v4`): the shared shell's three cards. */
  v4?: boolean;
  /** Mail v4's Task view: marks a Tasks task done or not; false when Tasks doesn't have it. */
  completeTask?: (taskId: string, done: boolean) => boolean;
} & V4ComposeProps;
