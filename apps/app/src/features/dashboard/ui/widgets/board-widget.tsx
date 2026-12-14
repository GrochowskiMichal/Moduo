// ANW-12 (specs/anw-v1.md decision 8, AC18) — the Board: D.I.s at work (with
// "available now" for those with a runner online), leases held, approvals
// waiting for me and questions waiting for me. Each row opens its item or its
// message in the D.I. channel. Offered only in ANW workspaces; an instance left
// on the layout renders nothing while ANW is off (catalog.ts's gallery gate
// hides the type but keeps placed instances).

import { Bot, CircleHelp, GitPullRequestArrow, Lock } from "lucide-react";
import type { ReactNode } from "react";

import { useAnw } from "@/features/anw/use-anw";
import { ENTITY_OPEN_EVENT } from "@/lib/entity-open";

import { useDashboardSource } from "../../context/dashboard-data-context";
import type { WidgetComponentProps } from "../../registry/types";
import { openEntity } from "../../widget-nav";
import {
  WidgetBodyRoot,
  WidgetEmpty,
  WidgetGroupLabel,
  WidgetList,
  WidgetLoading,
  WidgetRow,
} from "./widget-primitives";

/** Opens a conversation, or one message in it (chat's `?c=&m=` deep link). */
function openMessage(channelId: string, messageId?: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(ENTITY_OPEN_EVENT, {
      detail: messageId
        ? { type: "chat_channel", id: channelId, messageId }
        : { type: "chat_channel", id: channelId },
    }),
  );
}

function Group({ label, count, children }: { label: string; count: number; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <>
      <WidgetGroupLabel count={count}>{label}</WidgetGroupLabel>
      <WidgetList>{children}</WidgetList>
    </>
  );
}

export function BoardWidget(_props: WidgetComponentProps) {
  const anwOn = useAnw().enabled;
  const source = useDashboardSource("anwBoard");

  if (!anwOn) return null;
  const board = source.data;
  const empty =
    board.dis.length === 0 &&
    board.leases.length === 0 &&
    board.approvals.length === 0 &&
    board.questions.length === 0;
  if (source.loading && empty) return <WidgetLoading />;
  if (empty) return <WidgetEmpty>Nothing from D.I.s right now.</WidgetEmpty>;

  const room = board.channelId;
  return (
    <WidgetBodyRoot>
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
        <Group label="D.I.s at work" count={board.dis.length}>
          {board.dis.map((di) => (
            <WidgetRow
              key={di.id}
              icon={Bot}
              title={di.name}
              trailing={di.availableNow ? "available now" : undefined}
              onClick={room ? () => openMessage(room) : undefined}
            />
          ))}
        </Group>
        <Group label="Leases held" count={board.leases.length}>
          {board.leases.map((l) => (
            <WidgetRow
              key={`${l.entityType}:${l.entityId}`}
              icon={Lock}
              title={l.title || (l.entityType === "event" ? "Untitled event" : "Untitled task")}
              secondary={l.diName}
              onClick={() => openEntity(l.entityType, l.entityId)}
            />
          ))}
        </Group>
        <Group label="Approvals waiting for me" count={board.approvals.length}>
          {board.approvals.map((a) => (
            <WidgetRow
              key={a.id}
              icon={GitPullRequestArrow}
              title={a.title || (a.entityId ? "Untitled task" : "New task")}
              secondary={a.entityId ? "Change to approve" : "New task to approve"}
              onClick={() => openMessage(a.channelId, a.messageId)}
            />
          ))}
        </Group>
        <Group label="Questions waiting for me" count={board.questions.length}>
          {board.questions.map((q) => (
            <WidgetRow
              key={q.id}
              icon={CircleHelp}
              title={q.question}
              secondary={q.diName}
              onClick={() => openMessage(q.channelId, q.messageId)}
            />
          ))}
        </Group>
      </div>
    </WidgetBodyRoot>
  );
}
