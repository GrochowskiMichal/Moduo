// "New channel" (call 11, prototype round 6 frame 7 "a2"): a name and Private,
// nothing else. Its topic, link, people and announcement switch are set in
// Details afterwards (Channel settings…, Linked to, People's +). You become its
// manager. A role that may only create private channels starts (and stays)
// private. The server decides; its refusal shows inline.

import { type FormEvent, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

import { CHANNEL_NAME_MAX, channelNameProblem } from "../panel/details-model";

const errorText = (err: unknown) =>
  err instanceof Error && err.message ? err.message : "That didn't work. Try again.";

export type NewChannelDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What your role may create (`create_public` / `create_private`). */
  canCreatePublic: boolean;
  canCreatePrivate: boolean;
  onCreate: (input: { name: string; isPrivate: boolean }) => Promise<void>;
};

export function NewChannelDialog(props: NewChannelDialogProps) {
  const { open, onOpenChange } = props;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md gap-4" data-slot="new-channel">
        {open ? <NewChannelForm {...props} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function NewChannelForm({
  onOpenChange,
  canCreatePublic,
  canCreatePrivate,
  onCreate,
}: NewChannelDialogProps) {
  const [name, setName] = useState("");
  const [isPrivate, setPrivate] = useState(!canCreatePublic);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameProblem = channelNameProblem(name);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (busy || nameProblem) return;
    setBusy(true);
    setError(null);
    void onCreate({ name: name.trim(), isPrivate })
      .then(() => onOpenChange(false))
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setBusy(false));
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <DialogHeader>
        <DialogTitle>New channel</DialogTitle>
        <DialogDescription className="sr-only">Name the channel.</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="new-channel-name">Name</Label>
        <Input
          id="new-channel-name"
          autoFocus
          value={name}
          maxLength={CHANNEL_NAME_MAX}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
          aria-invalid={tried && !!nameProblem}
          aria-describedby={tried && nameProblem ? "new-channel-name-problem" : undefined}
        />
        {tried && nameProblem ? (
          <p id="new-channel-name-problem" className="text-xs text-destructive">
            {nameProblem}
          </p>
        ) : null}
      </div>
      <div className="flex items-start gap-3">
        <Switch
          id="new-channel-private"
          size="sm"
          className="mt-0.5"
          checked={isPrivate}
          disabled={!canCreatePublic || !canCreatePrivate}
          onCheckedChange={setPrivate}
          aria-describedby="new-channel-private-detail"
        />
        <div className="min-w-0">
          <Label htmlFor="new-channel-private">Private</Label>
          <p id="new-channel-private-detail" className="text-xs text-muted-foreground">
            Only the people you add can see it
          </p>
        </div>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={busy}>
          Create
        </Button>
      </DialogFooter>
    </form>
  );
}
