// "Channel settings…" (call 8, prototype round 6 frame 5 "dialog"): what a
// channel's managers and admins change, behind one click from Details. Name
// and topic (saved on Done), its managers, who posts (the announcement
// switch), Private (one way, through its confirm), its history, then Archive
// and Delete. Each switch applies at once, as it did in Details; the server
// decides every change and a refusal shows as a toast from the caller.

import { Archive, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";

import { PersonAvatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { GroupHeader } from "@/components/ui/group-header";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";

import type { ChatChannel, ChatHistoryEntry, ChatMember, ChatPerson } from "../model";
import { CHANNEL_NAME_MAX, channelNameProblem } from "../panel/details-model";
import { HistorySection } from "../panel/history-section";

const errorText = (err: unknown) =>
  err instanceof Error && err.message ? err.message : "That didn't work. Try again.";

export type ChannelSettingsDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channel: ChatChannel;
  members: readonly ChatMember[] | null;
  managers: readonly string[] | null;
  selfId: string;
  personOf: (id: string) => ChatPerson | undefined;
  /** Whether this person's role posts (only they can be made a manager). */
  canBeManager: (id: string) => boolean;
  history: readonly ChatHistoryEntry[] | null;
  onSave: (patch: { name?: string; topic?: string }) => Promise<void>;
  onSetManager: (userId: string, on: boolean) => void;
  onSetAnnouncement: (on: boolean) => void;
  /** Opens the one confirm (#33); it never goes back. */
  onMakePrivate: () => void;
  onArchive: () => void;
  /** Absent for General, which can't be deleted. */
  onDelete?: () => void;
};

export function ChannelSettingsDialog(props: ChannelSettingsDialogProps) {
  const { open, onOpenChange } = props;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md gap-4" data-slot="channel-settings">
        {open ? <SettingsForm {...props} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function SettingsForm({
  onOpenChange,
  channel,
  members,
  managers,
  selfId,
  personOf,
  canBeManager,
  history,
  onSave,
  onSetManager,
  onSetAnnouncement,
  onMakePrivate,
  onArchive,
  onDelete,
}: ChannelSettingsDialogProps) {
  const [name, setName] = useState(channel.name ?? "");
  const [topic, setTopic] = useState(channel.topic);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameProblem = channelNameProblem(name);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (nameProblem || busy) return;
    const patch = {
      name: name.trim() !== channel.name ? name.trim() : undefined,
      topic: topic !== channel.topic ? topic : undefined,
    };
    if (patch.name === undefined && patch.topic === undefined) {
      onOpenChange(false);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSave(patch);
      onOpenChange(false);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-col gap-4" noValidate>
      <DialogHeader>
        <DialogTitle>Channel settings</DialogTitle>
        <DialogDescription className="sr-only">
          Rename the channel, choose its managers and who posts, or archive or delete it.
        </DialogDescription>
      </DialogHeader>
      <div className="-mx-1 flex max-h-[60vh] min-h-0 flex-col gap-4 overflow-auto px-1">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="channel-settings-name">Name</Label>
          <Input
            id="channel-settings-name"
            value={name}
            maxLength={CHANNEL_NAME_MAX}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
            aria-invalid={tried && !!nameProblem}
          />
          {tried && nameProblem ? <p className="text-xs text-destructive">{nameProblem}</p> : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="channel-settings-topic">Topic</Label>
          <Input
            id="channel-settings-topic"
            value={topic}
            maxLength={250}
            placeholder="What it's for"
            onChange={(e) => {
              setTopic(e.target.value);
            }}
          />
        </div>
        <div className="flex flex-col">
          <SwitchRow
            id={`announce-${channel.id}`}
            label="Only managers can post"
            hint="Everyone else reads and reacts"
            checked={!!channel.managersOnly}
            onCheckedChange={onSetAnnouncement}
          />
          <SwitchRow
            id={`private-${channel.id}`}
            label="Private"
            hint="A private channel can't become public"
            checked={channel.isPrivate}
            // One way: on stays on; General stays public.
            disabled={channel.isPrivate || !!channel.isDefault}
            onCheckedChange={(on) => {
              if (on) onMakePrivate();
            }}
          />
        </div>
        <ManagersSection
          members={members}
          managers={managers}
          selfId={selfId}
          personOf={personOf}
          canBeManager={canBeManager}
          onSetManager={onSetManager}
        />
        <HistorySection history={history} selfId={selfId} personOf={personOf} />
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {!channel.isDefault ? (
        <>
          <Separator className="bg-hairline" />
          <div className="flex flex-wrap gap-2" data-slot="channel-settings-danger">
            <Button type="button" variant="outline" size="sm" onClick={onArchive}>
              <Archive aria-hidden className="size-icon-sm" />
              Archive channel
            </Button>
            {onDelete ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="text-destructive"
                onClick={onDelete}
              >
                <Trash2 aria-hidden className="size-icon-sm" />
                Delete channel
              </Button>
            ) : null}
          </div>
        </>
      ) : null}
      <DialogFooter>
        <Button type="submit" size="sm" disabled={busy}>
          Done
        </Button>
      </DialogFooter>
    </form>
  );
}

function SwitchRow({
  id,
  label,
  hint,
  checked,
  disabled,
  onCheckedChange,
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (on: boolean) => void;
}) {
  return (
    <div className="flex min-h-(--row-h) items-center justify-between gap-2.5 py-1">
      <label htmlFor={id} className="flex min-w-0 flex-col text-sm text-foreground">
        {label}
        <span className="text-xs text-subtle-foreground">{hint}</span>
      </label>
      <Switch
        id={id}
        size="sm"
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      />
    </div>
  );
}

/** Who manages it: a switch per person in it (a role that only reads can't be one). */
function ManagersSection({
  members,
  managers,
  selfId,
  personOf,
  canBeManager,
  onSetManager,
}: {
  members: readonly ChatMember[] | null;
  managers: readonly string[] | null;
  selfId: string;
  personOf: (id: string) => ChatPerson | undefined;
  canBeManager: (id: string) => boolean;
  onSetManager: (userId: string, on: boolean) => void;
}) {
  const managerSet = new Set(managers ?? []);
  const people = (members ?? [])
    .map((m) => ({ id: m.userId, person: personOf(m.userId) }))
    .filter((p) => !p.person?.former)
    .sort(
      (a, b) =>
        Number(managerSet.has(b.id)) - Number(managerSet.has(a.id)) ||
        (a.person?.name ?? "").localeCompare(b.person?.name ?? ""),
    );
  return (
    <section className="flex flex-col gap-0.5" aria-label="Managers">
      <GroupHeader as="h3" label="Managers" count={managerSet.size || undefined} />
      {members === null || managers === null ? (
        <p className="px-2 text-sm text-subtle-foreground">Loading…</p>
      ) : (
        <ul className="flex flex-col gap-px" data-slot="channel-settings-managers">
          {people.map(({ id, person }) => {
            const name = person?.name ?? "Member";
            const manager = managerSet.has(id);
            return (
              <li
                key={id}
                data-person={id}
                className="flex h-(--row-h-sm) min-w-0 items-center gap-2 px-2 text-sm"
              >
                <PersonAvatar name={name} id={id} src={person?.avatarUrl} size="icon" />
                <span className="min-w-0 flex-1 truncate text-foreground">
                  {id === selfId ? `${name} (you)` : name}
                </span>
                <Switch
                  size="sm"
                  aria-label={`${name} manages this channel`}
                  checked={manager}
                  disabled={!manager && !canBeManager(id)}
                  onCheckedChange={(on) => onSetManager(id, on)}
                />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
