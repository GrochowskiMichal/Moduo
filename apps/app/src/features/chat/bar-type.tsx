// New → Message and New → Channel in the bar (specs/search-and-new.md §4.2, SN-10; frames
// #new-message, #new-channel; Chat call 11).
//
// Message starts from who it's to: the line searches your conversations and people (the
// "To" rows); ↓ ↵ picks one, or type `@ana ` and the first match is picked. A pick is a To
// pill and the line becomes the message: ↵ sends, ⇧↵ is a new line. The toast's Undo takes
// the message back within 5 seconds (call 45 a). Schedule sends it later instead.
//
// Channel is a name and Private; members, topic and the rest are set in Details later. Names
// read without a "#" (Chat call 33).

import { CalendarClock, Plus, User } from "lucide-react";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import {
  moveActive,
  NEW_LINE_CLASS,
  NewFrame,
  type NewPill,
  NewRows,
  type NewTypeBodyProps,
} from "@/components/app/bar/new/new-frame";
import { PickerPill } from "@/components/ui/chip";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { ENTITY_OPEN_EVENT } from "@/lib/entity-open";
import { useTimeRegion } from "@/lib/time-region";
import { undoToast } from "@/lib/undo-toast";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { useWorkspace } from "@/providers/workspace-provider";

import { resolveEntityIcon } from "../spine/icon-map";
import {
  destinationLabel,
  messageBody,
  type MessageDestination,
  messageDestinations,
} from "./capture-type";
import type { ChatChannel, ChatPerson } from "./model";
import { scheduledLabel, sendLaterChoices } from "./schedule/send-later-times";

/** The bar's Undo takes a sent message back within this long (call 45 a, 14 Dec). The old
 *  capture keeps its 8 s (`SENT_UNDO_MS`) until SN-14 retires it. */
export const BAR_SENT_UNDO_MS = 5_000;

/** How many To rows show at once. */
const TO_ROWS = 8;

const openConversation = (channelId: string, messageId?: string) =>
  window.dispatchEvent(
    new CustomEvent(ENTITY_OPEN_EVENT, {
      detail: { type: "chat_channel", id: channelId, ...(messageId ? { messageId } : {}) },
    }),
  );

const keyOf = (d: MessageDestination) =>
  d.kind === "person" ? `p:${d.person.userId}` : `c:${d.channel.id}`;

/**
 * Who a message goes to once a destination is picked: a conversation stands alone; people
 * add up (a group message), and a person picked after a conversation replaces it.
 */
export function addRecipient(
  to: readonly MessageDestination[],
  d: MessageDestination,
): MessageDestination[] {
  if (d.kind === "conversation") return [d];
  const people = to.filter((t) => t.kind === "person");
  return people.some((t) => keyOf(t) === keyOf(d)) ? people : [...people, d];
}

/** "Ana", "Ana and Mike", "Ana, Mike and Celina". */
export function recipientsLabel(to: readonly MessageDestination[]): string {
  const names = to.map(destinationLabel);
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** A leading "@word " on the line: the word (to pick) and the rest (the message). */
export function leadingMention(line: string): { word: string; rest: string } | null {
  const m = /^@(\S+)\s(.*)$/s.exec(line);
  return m ? { word: m[1]!, rest: m[2]! } : null;
}

/** A row's icon, as Chat and Search draw the same conversation: a bubble, a lock for a
 *  private channel (CH3: never "#", which means tags). */
const iconOf = (d: MessageDestination) =>
  d.kind === "person"
    ? User
    : resolveEntityIcon(
        d.channel.kind === "dm" ? "chat_dm" : d.channel.isPrivate ? "chat_private" : "chat_channel",
      );

/** Your conversations, the people and the channels you're in, for the To rows. */
function useChatDirectory() {
  const { runtime, userId } = useAuth();
  const { selectedWorkspaceId: workspaceId } = useWorkspace();
  const [channels, setChannels] = useState<ChatChannel[]>([]);
  const [people, setPeople] = useState<ChatPerson[]>([]);
  const [memberOf, setMemberOf] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState(false);
  const selfId = userId ?? "";
  useEffect(() => {
    const chat = runtime?.chat;
    if (!chat || !workspaceId || !selfId) return;
    let live = true;
    void Promise.all([
      chat.listChannels(workspaceId),
      chat.people(workspaceId),
      chat.listMyMemberships(workspaceId, selfId),
    ])
      .then(([list, ppl, mine]) => {
        if (!live) return;
        setChannels(list);
        setPeople(ppl.data ?? []);
        // People come back as a result, not a throw: a failed read is said too.
        if (ppl.error) return setFailed(true);
        setMemberOf(new Set(mine.map((m) => m.channelId)));
        setFailed(false);
      })
      .catch(() => {
        // Said in the rows, so a failed read never looks like "nobody matches".
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [runtime, workspaceId, selfId]);
  return { runtime, workspaceId, selfId, channels, people, memberOf, failed };
}

export function MessageNewBody({
  token,
  tabsRow,
  draft,
  onDraftChange,
  onDone,
  registerEscape,
  onHints,
}: NewTypeBodyProps) {
  const { runtime, workspaceId, selfId, channels, people, memberOf, failed } = useChatDirectory();
  const region = useTimeRegion();
  const [line, setLine] = useState(draft);
  const [to, setTo] = useState<MessageDestination[]>([]);
  const [active, setActive] = useState(0);
  const [sendAt, setSendAt] = useState<Date | null>(null);
  const [laterOpen, setLaterOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const lineRef = useRef<HTMLTextAreaElement | null>(null);
  const busy = useRef(false);

  // Rows show while you pick who it's to: before the first pick, and for an "@word" being
  // typed to add someone.
  const adding = /^@(\S*)$/.exec(line);
  const picking = to.length === 0 || adding !== null;
  const filter = picking ? (adding ? adding[1]! : line.replace(/^@/, "")) : "";
  const options = useMemo(
    () =>
      picking
        ? messageDestinations(channels, people, selfId, filter, memberOf)
            .filter((d) => !to.some((t) => keyOf(t) === keyOf(d)))
            .slice(0, TO_ROWS)
        : [],
    [picking, channels, people, selfId, filter, memberOf, to],
  );
  const shown = Math.min(active, options.length - 1);

  // The foot says what ↵ does now: Pick while choosing who it's to, then Send.
  const hintsRef = useRef(onHints);
  useEffect(() => {
    hintsRef.current = onHints;
  });
  useEffect(() => {
    hintsRef.current?.({
      enter: picking ? "Pick" : sendAt ? "Schedule" : "Send",
      // ⇧↵ breaks a line in the message, not in the search for who it's to.
      shift: picking ? null : "New line",
    });
  }, [picking, sendAt]);

  // Esc while adding someone drops the "@word" first.
  const addingRef = useRef(false);
  useEffect(() => {
    addingRef.current = adding !== null && to.length > 0;
  });
  useEffect(() => {
    registerEscape(() => {
      if (!addingRef.current) return false;
      setLine("");
      return true;
    });
    return () => registerEscape(null);
  }, [registerEscape]);

  const type = (next: string) => {
    // "@ana hello": the first match for "ana" is picked; "hello" stays as the message.
    const lead = to.length === 0 ? leadingMention(next) : null;
    const hit = lead
      ? messageDestinations(channels, people, selfId, lead.word, memberOf)[0]
      : undefined;
    if (lead && hit) {
      setTo([hit]);
      next = lead.rest;
    }
    setLine(next);
    onDraftChange(next);
    setActive(0);
  };

  const pick = (index: number) => {
    const d = options[index];
    if (!d) return;
    setTo((list) => addRecipient(list, d));
    // The words typed to find them were the search, not the message.
    setLine("");
    onDraftChange("");
    setActive(0);
    lineRef.current?.focus();
  };

  const send = async () => {
    const chat = runtime?.chat;
    if (busy.current || !chat || !workspaceId || to.length === 0) return;
    const body = messageBody(line, null);
    if (!line.trim() || !body.trim()) return;
    busy.current = true;
    const where = recipientsLabel(to);
    const id = crypto.randomUUID();
    try {
      const first = to[0]!;
      const channel =
        first.kind === "conversation"
          ? first.channel
          : await chat.openDm({
              workspaceId,
              userIds: to.flatMap((t) => (t.kind === "person" ? [t.person.userId] : [])),
            });
      if (sendAt) {
        const res = await chat.schedule({
          id,
          channelId: channel.id,
          body,
          sendAt: sendAt.toISOString(),
        });
        if (res.error) throw new Error(res.error.message);
        onDraftChange("");
        onDone();
        undoToast(`${scheduledLabel(sendAt, new Date(), region.timeZone, region.hour12)}`, {
          description: `To ${where}`,
          onUndo: () =>
            void chat.scheduleCancel(id).then((r) => {
              if (r.error || !r.data) toast.error("It has gone already.");
            }),
          link: { label: "Open", onClick: () => openConversation(channel.id) },
        });
        return;
      }
      const res = await chat.send({ id, channelId: channel.id, body, replyToId: null });
      if (res.error) throw new Error(res.error.message);
      onDraftChange("");
      onDone();
      undoToast(`Sent to ${where}`, {
        id: `chat-sent-${id}`,
        durationMs: BAR_SENT_UNDO_MS,
        onUndo: () =>
          void chat.remove(id).then((r) => {
            if (r.error) toast.error("Couldn't take it back.");
          }),
        link: { label: "Open", onClick: () => openConversation(channel.id, id) },
      });
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Couldn't send that.");
    } finally {
      busy.current = false;
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (picking) {
      const moved = moveActive(e.key, shown, options.length, false);
      if (moved !== null) {
        e.preventDefault();
        setActive(moved);
        return;
      }
      if (e.key === "Enter") {
        // Nothing to pick: ↵ does nothing and the To rows stay (edge case); ⇧↵ breaks no
        // line in the search for who it's to.
        e.preventDefault();
        if (shown >= 0 && !e.shiftKey) pick(shown);
        return;
      }
    }
    if (e.key === "Backspace" && line === "" && to.length > 0) {
      // ⌫ on an empty line takes the last recipient off, as a pill's ⌫ does.
      e.preventDefault();
      setTo((list) => list.slice(0, -1));
      return;
    }
    if (e.key !== "Enter" || e.shiftKey) return;
    e.preventDefault();
    void send();
  };

  const pills: NewPill[] = to.map((d) => {
    const Icon = iconOf(d);
    return {
      key: keyOf(d),
      icon: <Icon aria-hidden className="size-icon-sm" />,
      label: `To ${destinationLabel(d)}`,
      undo: () => setTo((list) => list.filter((t) => keyOf(t) !== keyOf(d))),
    };
  });
  if (sendAt)
    pills.push({
      key: "later",
      icon: <CalendarClock aria-hidden className="size-icon-sm" />,
      label: scheduledLabel(sendAt, now, region.timeZone, region.hour12),
      undo: () => setSendAt(null),
    });

  const choices = sendLaterChoices(now, region.timeZone);
  const adds = sendAt ? null : (
    <PickerPill
      label="Schedule"
      offer
      icon={Plus}
      value={null}
      open={laterOpen}
      onOpenChange={(o) => {
        if (o) setNow(new Date());
        setLaterOpen(o);
      }}
      content={choices.map((c) => (
        <DropdownMenuItem key={c.id} onSelect={() => setSendAt(c.at)}>
          <CalendarClock aria-hidden />
          {scheduledLabel(c.at, now, region.timeZone, region.hour12)}
        </DropdownMenuItem>
      ))}
    />
  );

  return (
    <NewFrame
      slot="bar-new-message"
      token={token}
      tabsRow={tabsRow}
      destination={to.length ? recipientsLabel(to) : "Pick who it's to"}
      pills={pills.map((p) => ({ ...p, undo: () => (p.undo(), lineRef.current?.focus()) }))}
      adds={adds}
      line={
        <textarea
          ref={lineRef}
          // The bar opened on Message: the line is where you type.
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          rows={1}
          value={line}
          onChange={(e) => type(e.target.value)}
          onKeyDown={onKeyDown}
          aria-label={to.length ? "Message" : "Who it's to"}
          placeholder={
            to.length ? `Message to ${recipientsLabel(to)}` : "Who it's to, then the message"
          }
          role="combobox"
          aria-expanded={picking}
          aria-controls="bar-new-message-to"
          aria-activedescendant={picking && shown >= 0 ? `bar-new-message-to-${shown}` : undefined}
          className={cn(NEW_LINE_CLASS, "field-sizing-content max-h-40 resize-none")}
        />
      }
    >
      {picking ? (
        <NewRows
          id="bar-new-message-to"
          heading="To"
          active={shown}
          onPick={pick}
          empty={
            failed
              ? "Couldn't load your conversations. Close and try again."
              : "No conversation or person matches."
          }
          rows={options.map((d) => ({
            key: keyOf(d),
            icon: iconOf(d),
            label: destinationLabel(d),
            meta: d.kind === "person" ? "Direct message" : null,
          }))}
        />
      ) : null}
    </NewFrame>
  );
}

/** A channel's name as typed, without a leading "#" (names never carry one, call 33). */
export function channelName(line: string): string {
  return line
    .trim()
    .replace(/^#+\s*/, "")
    .trim();
}

export function ChannelNewBody({ token, tabsRow, draft, onDraftChange, onDone }: NewTypeBodyProps) {
  const { runtime, userId } = useAuth();
  const { selectedWorkspaceId: workspaceId, workspaces } = useWorkspace();
  const [line, setLine] = useState(draft);
  const [isPrivate, setPrivate] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const busy = useRef(false);
  const name = channelName(line);
  const space = workspaces?.find((w) => w.id === workspaceId)?.name ?? "Chat";

  const type = (next: string) => {
    setLine(next);
    onDraftChange(next);
  };

  const make = (more: boolean) => {
    const chat = runtime?.chat;
    if (busy.current || !chat || !workspaceId || !userId || !name) return;
    busy.current = true;
    const saved = chat.createChannel({ workspaceId, name, isPrivate }).then(
      (c) => c.id,
      (e: unknown) => {
        toast.error(e instanceof Error && e.message ? e.message : "Couldn't make the channel.");
        return null;
      },
    );
    // A new channel has nothing in it yet: Undo deletes it (to Recently deleted, CH62).
    const toastId = undoToast(name, {
      description: isPrivate ? "Private channel" : "Channel",
      onUndo: () =>
        void saved.then(async (id) => {
          if (!id) return;
          await chat.deleteChannel(id).catch(() => toast.error(`Couldn't undo ${name}.`));
        }),
      link: { label: "Open", onClick: () => void saved.then((id) => id && openConversation(id)) },
    });
    void saved.then((id) => {
      if (!id) toast.dismiss(toastId);
    });
    if (!more) return onDone();
    busy.current = false;
    type("");
    inputRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    e.preventDefault();
    make(e.metaKey || e.ctrlKey);
  };

  return (
    <NewFrame
      slot="bar-new-channel"
      token={token}
      tabsRow={tabsRow}
      destination={space}
      pills={[]}
      adds={
        <span className="flex items-center gap-2 text-sm text-foreground">
          <Switch
            id="bar-new-channel-private"
            size="sm"
            checked={isPrivate}
            onCheckedChange={setPrivate}
          />
          <label htmlFor="bar-new-channel-private">Private</label>
        </span>
      }
      note="Members, topic and the rest are set in Details later."
      line={
        <input
          ref={inputRef}
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          value={line}
          onChange={(e) => type(e.target.value)}
          onKeyDown={onKeyDown}
          aria-label="Channel name"
          placeholder="Channel name"
          className={NEW_LINE_CLASS}
        />
      }
    />
  );
}
