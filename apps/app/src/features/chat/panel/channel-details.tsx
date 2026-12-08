// Details as the right panel draws it for the open conversation, with the
// dialogs it opens (CV-8b, CV-15): DetailsView wired to the store, and the
// manager's add-people, rename, make-private and delete dialogs. Moved out of
// chat-screen.tsx so the screen stays under its size ratchet.

import { useState } from "react";
import { toast } from "sonner";

import type { ModuoRuntime } from "@/lib/runtime.types";
import type { PresenceState } from "@/lib/statuses/model";

import type { ChainEntry } from "../chains";
import {
  AddPeopleDialog,
  ConfirmDialog,
  EditChannelDialog,
  makePrivateCopy,
} from "../dialogs/channel-dialogs";
import type { ChatChannel, ChatMember, ChatMessage, ChatPerson } from "../model";
import { conversationTitle } from "../shell/sidebar-model";
import type { ChatStore } from "../store/store";
import { DetailsView } from "./details-view";
import { ChannelLinkSection } from "./link-section";
import type { ConversationDetails } from "./use-conversation-details";

const errorText = (err: unknown, fallback: string) =>
  err instanceof Error && err.message ? err.message : fallback;

export type ChannelDetailsProps = {
  store: ChatStore | null;
  runtime: ModuoRuntime | null;
  channel: ChatChannel;
  member: ChatMember | null;
  selfId: string;
  personOf: (id: string) => ChatPerson | undefined;
  canBeManager: (id: string) => boolean;
  online: (id: string) => boolean;
  stateOf: (id: string) => PresenceState;
  statusOf: (id: string) => string;
  details: ConversationDetails;
  managers: readonly string[] | null;
  /** A manager in effect or an admin. */
  canManage: boolean;
  /** Your role posts in chat. */
  canPost: boolean;
  /** The workspace's plan doesn't include chat. */
  paused: boolean;
  /** Everyone in the workspace (add people). */
  people: readonly ChatPerson[];
  chains: { open: ChainEntry[]; wrapped: ChainEntry[] } | null;
  onOpenChain: (root: ChatMessage) => void;
  onOpenPerson: (userId: string) => void;
  onOpenMessage: (message: ChatMessage) => void;
  /** You left or deleted it: the screen moves off it. */
  onGone: () => void;
};

export function ChannelDetails({
  store,
  runtime,
  channel,
  member,
  selfId,
  personOf,
  canBeManager,
  online,
  stateOf,
  statusOf,
  details,
  managers,
  canManage,
  canPost,
  paused,
  people,
  chains,
  onOpenChain,
  onOpenPerson,
  onOpenMessage,
  onGone,
}: ChannelDetailsProps) {
  const [dialog, setDialog] = useState<"add" | "edit" | "private" | "delete" | null>(null);
  const close = (open: boolean) => {
    if (!open) setDialog(null);
  };
  const guarded = (run: () => Promise<unknown>, fallback: string) =>
    void run().catch((err: unknown) => toast(errorText(err, fallback)));
  const channelTitle = conversationTitle(channel, selfId, personOf);

  return (
    <>
      <DetailsView
        canBeManager={canBeManager}
        channel={channel}
        member={member}
        selfId={selfId}
        personOf={personOf}
        online={online}
        stateOf={stateOf}
        statusOf={statusOf}
        members={details.members}
        pinned={details.pinned}
        decisions={details.decisions}
        keyReaders={details.keyReaders}
        history={details.history}
        canArchive={
          channel.kind === "channel" &&
          canManage &&
          !paused &&
          (!channel.isDefault || !!channel.archivedAt)
        }
        managers={managers}
        canManage={canManage && !paused}
        canAddPeople={
          !paused && (channel.isPrivate ? canManage : canPost && (canManage || !!member))
        }
        onAddPeople={() => setDialog("add")}
        onRemovePerson={(userId) =>
          guarded(async () => {
            await store?.removeMember(channel.id, userId);
            toast(`Removed ${personOf(userId)?.name ?? "them"} from ${channelTitle}`);
          }, "Couldn't remove them.")
        }
        onSetManager={(userId, on) =>
          guarded(
            () => store?.setManager(channel.id, userId, on) ?? Promise.resolve(),
            "Couldn't change the managers.",
          )
        }
        onSetAnnouncement={(on) =>
          guarded(
            () => store?.setAnnouncement(channel.id, on) ?? Promise.resolve(),
            "Couldn't change who posts.",
          )
        }
        onMakePrivate={() => setDialog("private")}
        onEditChannel={() => setDialog("edit")}
        onDelete={channel.isDefault ? undefined : () => setDialog("delete")}
        onNotify={(notifyLevel) =>
          guarded(
            () => store?.setPrefs(channel.id, { notifyLevel }) ?? Promise.resolve(),
            "Couldn't save that setting.",
          )
        }
        onPinToSidebar={(starred) =>
          guarded(
            () => store?.setPrefs(channel.id, { starred }) ?? Promise.resolve(),
            "Couldn't pin it.",
          )
        }
        onArchive={(archived) =>
          guarded(
            () => store?.archiveChannel(channel.id, archived) ?? Promise.resolve(),
            "Couldn't archive the channel.",
          )
        }
        onLeave={() =>
          guarded(async () => {
            await store?.leave(channel.id);
            onGone();
          }, "Couldn't leave the channel.")
        }
        onOpenPerson={onOpenPerson}
        onOpenMessage={onOpenMessage}
        chains={chains}
        onOpenChain={onOpenChain}
        linkSection={
          <ChannelLinkSection
            key={channel.id}
            channel={channel}
            runtime={runtime}
            canLink={
              !!member &&
              canPost &&
              (!channel.managersOnly || canManage) &&
              !channel.archivedAt &&
              !paused
            }
            canAddPeople={
              !channel.archivedAt && !paused && (channel.isPrivate ? canManage : canPost)
            }
            memberIds={new Set((details.members ?? []).map((m) => m.userId))}
            onLink={(link) => store?.linkChannel(channel.id, link) ?? Promise.resolve()}
            onAddPeople={(ids) => store?.addMembers(channel.id, ids) ?? Promise.resolve()}
          />
        }
      />
      {channel.kind === "channel" ? (
        <>
          <AddPeopleDialog
            open={dialog === "add"}
            onOpenChange={close}
            channelName={channelTitle}
            people={people.filter(
              (p) => !(details.members ?? []).some((m) => m.userId === p.userId),
            )}
            onAdd={async (ids) => {
              const added = (await store?.addMembers(channel.id, ids)) ?? 0;
              // The server skips anyone already in it or no longer in the workspace,
              // and (for someone who isn't a manager) anyone a manager removed.
              if (added < ids.length) {
                const why = canManage
                  ? "the rest are already in it or have left the workspace."
                  : "only a manager can add back someone who was removed.";
                toast(
                  added === 0
                    ? `Nobody was added: ${why}`
                    : `Added ${added} of ${ids.length}: ${why}`,
                );
              }
            }}
          />
          <EditChannelDialog
            open={dialog === "edit"}
            onOpenChange={close}
            channel={channel}
            canRename={canManage}
            onSave={async (patch) => {
              if (patch.name === undefined && patch.topic === undefined) return;
              await store?.updateChannel(channel.id, patch);
            }}
          />
          <ConfirmDialog
            slot="make-private"
            open={dialog === "private"}
            onOpenChange={close}
            {...makePrivateCopy(channelTitle, details.members?.length ?? 0)}
            action="Make private"
            onConfirm={() =>
              guarded(
                () => store?.makePrivate(channel.id) ?? Promise.resolve(),
                "Couldn't make it private.",
              )
            }
          />
          <ConfirmDialog
            slot="delete-channel"
            open={dialog === "delete"}
            onOpenChange={close}
            title={`Delete ${channelTitle}?`}
            body="It goes to Recently deleted for 30 days, where its managers and admins can restore it. After that it's gone for good."
            action="Delete"
            destructive
            onConfirm={() =>
              guarded(async () => {
                await store?.deleteChannel(channel.id);
                onGone();
                toast(`Deleted ${channelTitle}`);
              }, "Couldn't delete the channel.")
            }
          />
        </>
      ) : null}
    </>
  );
}
