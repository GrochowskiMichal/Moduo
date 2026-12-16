// Chat's "now" line in Home's Team now (CV-22, CH70; HW-23, the studio's
// `teamW`): Active, Focusing on … until …, Away, or a status ("On vacation
// until Oct 20"), from `chat_now` (CV-17) and presence on the workspace's chat
// topic. Both are read as the signed-in viewer: `chat_now` answers members
// only, with a task only when its person shares it and the viewer can see it,
// and the presence topic is members only. Nothing to say is null.
//
// Home's words differ from Chat's own `nowLine` in two ways: no emoji (Home's
// copy rule) and no comma before "until" (the studio's frames).

import { useCallback } from "react";

import { useChatPresence } from "@/features/chat/store/react";
import type { TeamNow, TeamNowTone } from "@/features/dashboard/team-now";
import {
  type PersonNow,
  type PersonStatus,
  type PresenceState,
  presenceStateOf,
  untilText,
} from "@/lib/statuses/model";
import { usePeopleNow } from "@/lib/statuses/store";
import { useAuth } from "@/providers/auth-provider";

/** A status's tone: a meeting is busy, sick or on vacation is away, do not disturb is busy. */
function statusTone(status: PersonStatus): TeamNowTone {
  if (status.preset === "meeting") return "busy";
  if (status.preset === "sick" || status.preset === "vacation") return "away";
  return status.dnd ? "busy" : "plain";
}

/** One person's line on Home: the status, Focusing, Away, or Active when reachable. */
export function teamNow(
  person: PersonNow | undefined,
  state: PresenceState,
  now: Date = new Date(),
): TeamNow | null {
  const status = person?.status;
  const words = status ? (status.text ?? (status.dnd ? "Do not disturb" : "")) : "";
  if (status && words) {
    return { text: words, tail: untilText(status.clearAt, now), tone: statusTone(status) };
  }
  if (person?.focusing) {
    const on = person.focusTaskTitle ? ` on ${person.focusTaskTitle}` : "";
    return { text: `Focusing${on}`, tail: untilText(person.focusUntil, now), tone: "busy" };
  }
  if (state === "away") return { text: "Away", tail: "", tone: "away" };
  if (state === "reachable") return { text: "Active", tail: "", tone: "plain" };
  return null;
}

/** The line's words in one string ("" for nothing to say). */
export function teamNowText(
  person: PersonNow | undefined,
  state: PresenceState,
  now: Date = new Date(),
): string {
  const line = teamNow(person, state, now);
  if (!line) return "";
  return line.tail ? `${line.text} ${line.tail}` : line.text;
}

/** The hook Home's Team now calls once per tile (registered through `registerTeamNow`). */
export function useChatTeamNow(workspaceId: string | null): (userId: string) => TeamNow | null {
  const { userId: viewerId } = useAuth();
  const peopleNow = usePeopleNow(viewerId, workspaceId);
  const presence = useChatPresence(workspaceId, viewerId, Boolean(viewerId && workspaceId));
  return useCallback(
    (userId: string) => {
      const person = peopleNow.people.get(userId);
      const state = presenceStateOf({
        online: presence.online.has(userId),
        away: presence.away.has(userId),
        dnd: person?.dnd,
        focusing: person?.focusing,
      });
      return teamNow(person, state);
    },
    [peopleNow, presence],
  );
}
