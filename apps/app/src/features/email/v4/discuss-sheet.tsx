// Discuss in chat (⇧C) in Mail v4 (specs/mail-v4.md §9, AC50; #chat, #drop-channel,
// 2a:sheets-postfail): the channel or person, the email's card with the excerpt you
// picked (or how to pick one), who sees what, your message, and Cancel or Post ⌘↵.
// Nothing posts without Post; a failed post keeps your message and offers Retry, under
// the same message id so a retry can't post twice (a new one when you switch the place).
// A drop on a channel opens this sheet on that channel (61 a).

import { MessageSquare } from "lucide-react";
import { useState } from "react";

import { PersonAvatar } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { V4Excerpt, V4Sheet, V4SheetFailed } from "./sheet-kit";
import type { V4ChatPlace, V4PostInput } from "./work-port";

export type V4DiscussCard = {
  sender: string;
  /** "9:12" or "Mon". */
  when: string;
  /** The subject, or "Spring campaign: hero photos… and 1 more". */
  title: string;
};

export function V4DiscussSheet(props: {
  places: readonly V4ChatPlace[];
  place: string | null;
  card: V4DiscussCard;
  excerpt: string;
  onPost: (input: Omit<V4PostInput, "senders">) => Promise<void>;
  onClose: () => void;
}) {
  const [placeId, setPlaceId] = useState(props.place ?? "");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [failedAt, setFailedAt] = useState<string | null>(null);
  // One id per place: a Retry to the same place can't post twice, and a Retry after you
  // switched the place is a new message there (going back reuses that place's id).
  const [ids] = useState(() => new Map<string, string>());
  const messageIdFor = (place: string) => {
    let id = ids.get(place);
    if (!id) {
      id = crypto.randomUUID();
      ids.set(place, id);
    }
    return id;
  };
  const to = props.places.find((p) => p.id === placeId) ?? null;
  const channels = props.places.filter((p) => p.kind === "channel");
  const people = props.places.filter((p) => p.kind === "person");
  const submit = () => {
    if (!to) return;
    setBusy(true);
    setFailedAt(null);
    props
      .onPost({ to, message, excerpt: props.excerpt, messageId: messageIdFor(to.id) })
      .catch(() => setFailedAt(to.name))
      .finally(() => setBusy(false));
  };
  return (
    <V4Sheet
      data="chat"
      title="Discuss in chat"
      description="Post the email's card and your message to a channel or a person."
      action="Post"
      canSubmit={!!to}
      busy={busy}
      onSubmit={submit}
      onClose={props.onClose}
    >
      <Select value={placeId} onValueChange={setPlaceId}>
        <SelectTrigger aria-label="Channel or person" className="w-full justify-start">
          <MessageSquare aria-hidden className="size-icon-sm" />
          <span className="min-w-0 flex-1 truncate text-left">
            <SelectValue placeholder="Channel or person" />
          </span>
        </SelectTrigger>
        <SelectContent>
          {channels.length > 0 ? (
            <SelectGroup>
              <SelectLabel>Channels</SelectLabel>
              {channels.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectGroup>
          ) : null}
          {people.length > 0 ? (
            <SelectGroup>
              <SelectLabel>People</SelectLabel>
              {people.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectGroup>
          ) : null}
        </SelectContent>
      </Select>
      <div
        data-chat-card
        className="flex flex-col gap-1 rounded-md border border-border bg-card px-3 py-2.5"
      >
        <span className="flex items-center gap-2">
          <PersonAvatar name={props.card.sender} size="sm" />
          <b className="font-semibold">{props.card.sender}</b>
          <span className="text-xs text-subtle-foreground">{props.card.when}</span>
        </span>
        <span className="font-medium">{props.card.title}</span>
        <V4Excerpt text={props.excerpt} />
      </div>
      <p className="text-xs text-subtle-foreground">
        Teammates see the subject, the sender and the excerpt you pick. The email stays on your
        computer.
      </p>
      <Input
        aria-label="Your message"
        placeholder="Your message"
        value={message}
        autoFocus
        onChange={(e) => setMessage(e.target.value)}
      />
      {failedAt ? (
        <V4SheetFailed
          text={`Couldn't post to ${failedAt}. Your message is kept.`}
          onRetry={submit}
        />
      ) : null}
    </V4Sheet>
  );
}
