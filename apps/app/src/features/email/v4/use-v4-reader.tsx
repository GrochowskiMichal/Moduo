// Mail v4's reader on the page (specs/mail-v4.md §3, MV4-3): the reader in the
// centre's email slot for Full and Split, its toolbar and ⋯ menu onto the page's
// intents (the ones later blocks own go to named intents: Set aside MV4-6, Discuss in
// chat and Assign MV4-10), the reader's keys (y, ⇧Y, ⇧N on an invite, ⇧C, ⇧D, @, ⌘P,
// o) and the right panel's Today on an invite's date. Runs either way; off, it's idle.

import { type ReactNode, useCallback, useRef, useState } from "react";
import { toast } from "sonner";

import { isMacPlatform } from "@/lib/hotkeys/use-app-hotkeys";
import { getRuntime } from "@/lib/runtime";
import type {
  MailAccount,
  MailEngine,
  MailOpInput,
  MailThread,
  MailView,
} from "@/lib/runtime.types.mail-engine";

import { dispatchOpenSettings } from "../../settings/settings-events";
import type { ComposeKind } from "../compose/session";
import type { MailBehavior } from "../engine/behavior";
import type { MailKeyId } from "../keys";
import { type MailPanelDay, showMailPanel } from "../panels/side-panel";
import { TodayDayGrid } from "../panels/today-panel";
import type { ReaderSendNotes } from "../reader/mail-reader";
import type { ReaderMoreActions } from "../reader/more-menu";
import type { ReaderLinks } from "../reader/thread-links";
import { openMailRules, type WhyNames } from "../reader/why-here";
import type { MailStore } from "../store/mail-store";
import { groupSender } from "./grouped-senders";
import { MailReaderV4, type V4InviteDay, type V4ReaderApi } from "./mail-reader-v4";
import type { V4ReaderAction } from "./reader-toolbar";
import { useReaderWorld } from "./use-reader-extras";

/** What the shell hands the v4 reader: Full or Split, the list's order and the way back. */
export type V4ReaderSlot = {
  full: boolean;
  ids: readonly string[];
  backLabel: string;
  onBack: () => void;
  go: (threadId: string) => void;
};

const COMPOSE: Partial<Record<V4ReaderAction, ComposeKind>> = {
  reply: "reply",
  "reply-all": "reply-all",
  forward: "forward",
};

const INTENT: Partial<Record<V4ReaderAction, MailKeyId>> = {
  snooze: "email.snooze",
  // MV4-6 builds Set aside; the intent is wired now.
  "set-aside": "email.set-aside",
  task: "email.convert",
  link: "email.link",
  note: "email.note",
  move: "email.move",
  // MV4-10 builds the Discuss in chat and Assign sheets.
  discuss: "email.discuss",
  assign: "email.assign",
};

/** The summary line under the subject opens Details (⌥4, specs/mail-v4.md §3, §8). */
export function openMailDetails(store: MailStore): void {
  showMailPanel(store, "details");
}

/** "Remove from calendar" on a cancelled invite: Calendar removes its event. Calendar
 *  has no remove for an invite's event yet, so this is the named place it lands. */
function removeFromCalendar(_threadId: string): void {}

/** The settings item "Move to Personal" saves: the engine's classifier reads `address`
 *  and `section` (a tab key) from a `sender_override` (src-tauri `mail/rules.rs`). */
export function senderToPersonal(address: string) {
  return {
    kind: "sender_override" as const,
    value: { address: address.trim().toLowerCase(), section: "personal" },
  };
}

/** "Move to Personal": mail from this sender goes to Personal from now on. */
async function moveSenderToPersonal(address: string): Promise<void> {
  const email = getRuntime()?.email;
  if (!email) throw new Error("Settings aren't available here.");
  await email.upsertSetting({ id: crypto.randomUUID(), ...senderToPersonal(address) });
}

export type UseV4ReaderArgs = {
  enabled: boolean;
  store: MailStore;
  engine: MailEngine | null;
  version: number;
  behavior: Pick<MailBehavior, "remoteImages" | "trackerBlocking">;
  accounts: readonly MailAccount[];
  selfAddresses: readonly string[];
  contacts: ReadonlySet<string>;
  now: () => number;
  view: MailView | null;
  whyNames: WhyNames;
  /** Today's reader wiring (links, the ⋯ actions, send notes, the Screener, remind). */
  wiring: {
    links: ReaderLinks | null;
    props: {
      more?: ReaderMoreActions | null;
      sendNotes?: ReaderSendNotes | null;
      who?: { screened: boolean } | null;
    };
    openRemind: (threadIds: string[]) => void;
  };
  onIntent: (intent: MailKeyId, threadIds: string[]) => void;
  openCompose: (kind: ComposeKind, threadId: string, messageId?: string) => void;
  act: (kind: MailOpInput["kind"], threadIds: string[]) => void;
  /** ⇧C (Schedule): an event from the email with its people as guests (Calendar's create,
   *  linked, AC48); only with the spine. */
  schedule: (threadId: string, guests: { email: string; name?: string }[]) => void;
  canSchedule: boolean;
  /** "Send again" (#sent): a copy of the email you sent opens as a new draft. */
  sendAgain?: (threadId: string) => void;
};

export function useV4Reader(a: UseV4ReaderArgs) {
  const world = useReaderWorld(a.now(), a.enabled);
  const api = useRef<V4ReaderApi | null>(null);
  const [day, setDay] = useState<V4InviteDay | null>(null);
  const onInviteDay = useCallback((d: V4InviteDay | null) => setDay(d), []);
  const mac = isMacPlatform();
  const { store } = a;
  const { links, openRemind } = a.wiring;
  const more = a.wiring.props.more;
  const sendNotes = a.wiring.props.sendNotes ?? null;
  const screened = !!a.wiring.props.who?.screened;
  const engine = a.engine;
  const selfAddresses = a.selfAddresses;
  /** ⇧C: everyone on the conversation but you is a guest. */
  const schedule = a.canSchedule
    ? (threadId: string) =>
        void (engine ? engine.getThread(threadId) : Promise.resolve(null)).then(
          (thread) => a.schedule(threadId, guestsOf(thread, selfAddresses)),
          () => a.schedule(threadId, []),
        )
    : undefined;

  const onAction = (action: V4ReaderAction, thread: MailThread) => {
    const row = thread.row;
    const id = row.threadId;
    const compose = COMPOSE[action];
    const intent = INTENT[action];
    if (compose) return a.openCompose(compose, id);
    if (intent) return a.onIntent(intent, [id]);
    const self = new Set(a.selfAddresses.map((x) => x.toLowerCase()));
    const sender = [...thread.messages]
      .reverse()
      .find((m) => !self.has(m.from.email.toLowerCase()))?.from;
    switch (action) {
      case "done":
        return a.act("done", [id]);
      case "pin":
        return a.act(row.pinned ? "unpin" : "pin", [id]);
      case "unread":
        return a.act(row.unread ? "mark_read" : "mark_unread", [id]);
      case "delete":
        return a.act("delete", [id]);
      case "remind":
        return openRemind([id]);
      case "schedule":
        return schedule?.(id);
      case "mute":
        return more?.mute(row);
      case "spam":
        return more?.spam(row);
      case "print":
        return window.print();
      case "send-again":
        return a.sendAgain?.(id);
      case "group": {
        if (!sender) return;
        groupSender(sender.email);
        toast(`Mail from ${sender.name.trim() || sender.email} is grouped in the Inbox`);
        return;
      }
      default:
        return;
    }
  };

  /** The reader's keys; true when it took the key. */
  const onKey = (intent: MailKeyId, threadIds: string[]): boolean => {
    if (!a.enabled) return false;
    const id = threadIds[0];
    switch (intent) {
      // y is Allow in New senders; elsewhere it answers an open invite.
      case "email.allow":
        return !screened && (api.current?.answer("accept") ?? false);
      case "email.maybe":
        api.current?.answer("maybe");
        return true;
      case "email.decline":
        api.current?.answer("decline");
        return true;
      case "email.expand-all":
        api.current?.expandAll();
        return true;
      case "email.schedule":
        if (id) schedule?.(id);
        return true;
      case "email.print":
        window.print();
        return true;
      default:
        return false;
    }
  };

  const render = (threadId: string | null, slot: V4ReaderSlot, composer?: ReactNode) => (
    <MailReaderV4
      engine={a.engine}
      threadId={threadId}
      version={a.version}
      behavior={a.behavior}
      accounts={a.accounts}
      selfAddresses={a.selfAddresses}
      contacts={a.contacts}
      now={a.now}
      full={slot.full}
      backLabel={slot.backLabel}
      onBack={slot.onBack}
      ids={slot.ids}
      onGo={slot.go}
      world={world}
      links={links}
      done={a.view?.kind === "unified" && a.view.role === "archive"}
      onAction={onAction}
      onMessageAction={(action, tid, messageId) => a.openCompose(action, tid, messageId)}
      onOpenDetails={() => openMailDetails(store)}
      onOpenTask={() => showMailPanel(store, "task")}
      why={{
        names: a.whyNames,
        onEditRule: openMailRules,
        onMoveToPersonal: (address) =>
          void moveSenderToPersonal(address).then(
            () => toast("Mail from this sender goes to Personal from now on"),
            (e: unknown) =>
              toast.error(e instanceof Error && e.message ? e.message : "Couldn't move it."),
          ),
      }}
      onConnectCalendar={() => dispatchOpenSettings({ section: "integrations" })}
      onRemoveFromCalendar={removeFromCalendar}
      sendNotes={sendNotes}
      composer={composer}
      apiRef={api}
      onInviteDay={onInviteDay}
      detailsKey={mac ? "⌥4" : "Alt+4"}
    />
  );

  const panelDay: MailPanelDay | null =
    a.enabled && day
      ? {
          key: day.key,
          title: day.title,
          body: <TodayDayGrid heading={day.heading} note={dayNote(day)} events={day.events} />,
        }
      : null;

  return { render, onKey, day: panelDay, world };
}

/** The conversation's people but you, once each: the guests ⇧C invites (AC48). */
export function guestsOf(
  thread: Pick<MailThread, "messages"> | null,
  self: readonly string[],
): { email: string; name?: string }[] {
  const mine = new Set(self.map((x) => x.toLowerCase()));
  const out = new Map<string, { email: string; name?: string }>();
  for (const m of thread?.messages ?? []) {
    for (const p of [m.from, ...m.to, ...m.cc]) {
      const email = p.email.trim().toLowerCase();
      if (!email || mine.has(email) || out.has(email)) continue;
      out.set(email, p.name?.trim() ? { email, name: p.name.trim() } : { email });
    }
  }
  return [...out.values()];
}

/** "5 events, 1 h free" between 9:00 and 17:00 (the Today view's heading). */
function dayNote(day: V4InviteDay): string {
  const n = day.events.length;
  const from = 9;
  const to = 17;
  const busy = new Array(to - from).fill(false) as boolean[];
  for (const e of day.events) {
    const s = new Date(e.startMs).getHours();
    const end = new Date(e.endMs);
    const t = end.getHours() + (end.getMinutes() > 0 ? 1 : 0);
    for (let h = Math.max(s, from); h < Math.min(t, to); h++) busy[h - from] = true;
  }
  const free = busy.filter((b) => !b).length;
  return `${n} ${n === 1 ? "event" : "events"}, ${free} h free`;
}
