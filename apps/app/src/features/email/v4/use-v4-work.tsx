// Mail v4's links that reach other people (specs/mail-v4.md §9, MV4-10; AC49–AC52):
// Assign (@) and Discuss in chat (⇧D) open their sheets; a drag shows "Drop to link" in
// the right panel and a drop links with Undo (a channel opens Discuss in chat instead);
// and the focused email is offered to Quick capture ("Link to: …", linked only when
// clicked). Runs inside the right card's hook (`panel-card.tsx`), so the page only places
// its `sheets`. The real backend is Tasks, Chat and the spine; the v4 fixture's stand-in
// takes over in the lab (`testing/v4-work-world.ts`).

import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { type CaptureSource, useCaptureSource } from "@/lib/capture-source";
import { getRuntime } from "@/lib/runtime";
import type { MailThreadRow } from "@/lib/runtime.types.mail-engine";
import { undoToast } from "@/lib/undo-toast";
import { useAuth } from "@/providers/auth-provider";

import { canBeAssignee } from "../../sharing/rules";
import type { WorkspaceMember } from "../../workspaces/types";
import { WorkspaceContext } from "../../workspaces/workspace-context";
import type { MailSpineCommands, MailThreadLink } from "../commands/spine";
import { mailFixtureScenario } from "../engine/behavior";
import type { MailKeyId } from "../keys";
import { bumpThreadLinks } from "../reader/thread-links";
import type { MailStore } from "../store/mail-store";
import { V4AssignSheet } from "./assign-sheet";
import { markAssigned, unmarkAssigned } from "./assigned-marks";
import { V4DiscussSheet } from "./discuss-sheet";
import { endV4Drag, moveV4Drag, useV4Drag, type V4Drag } from "./drag-state";
import { V4DragGhost, V4DropPanel } from "./drop-panel";
import { readerExcerpt } from "./frame-selection";
import { clockOf, dayLabel, firstName, type V4PanelPerson } from "./panel-model";
import {
  createRuntimeWork,
  dropTargetsFrom,
  emailsLabel,
  linkedToast,
  senderOfRow,
  shortSubject,
  type V4ChatPlace,
  type V4DropTarget,
  type V4Teammate,
  type V4WorkPort,
} from "./work-port";

type Sheet =
  | { kind: "assign"; row: MailThreadRow; excerpt: string; teammates: V4Teammate[] }
  | {
      kind: "chat";
      rows: MailThreadRow[];
      excerpt: string;
      places: V4ChatPlace[];
      place: string | null;
    };

export type UseV4WorkArgs = {
  enabled: boolean;
  /** The v4 fixture's world: its stand-in replaces Tasks and Chat. */
  fixture: boolean;
  store: MailStore;
  spine: MailSpineCommands | null;
  rowOf: (threadId: string) => Promise<MailThreadRow | null>;
  /** The email the panel follows (the focused one). */
  threadId: string | null;
  row: MailThreadRow | null;
  selfAddresses: readonly string[];
  now: () => number;
  linked: readonly MailThreadLink[];
  person: V4PanelPerson | null;
};

/** The workspace's people: everyone active but you. For Assign (`assignable`), only those
 *  who can work in Tasks (a viewer can't be an assignee); a member whose permissions
 *  haven't loaded yet is kept, and Tasks' assign op checks again. Discuss in chat offers
 *  everyone. */
export function teammatesFrom(
  members: readonly Pick<
    WorkspaceMember,
    "userId" | "displayName" | "isActive" | "removedAt" | "perms"
  >[],
  userId: string | null,
  assignable = true,
): V4Teammate[] {
  return members
    .filter((m) => m.isActive && !m.removedAt && m.userId !== userId)
    .filter((m) => !assignable || !m.perms?.length || canBeAssignee(m.perms))
    .map((m) => ({ id: m.userId, name: m.displayName?.trim() || "Teammate" }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function useTeammates(): { assignable: V4Teammate[]; people: V4Teammate[] } {
  const ws = useContext(WorkspaceContext);
  const { userId } = useAuth();
  const members = ws?.members;
  return useMemo(
    () => ({
      assignable: teammatesFrom(members ?? [], userId),
      people: teammatesFrom(members ?? [], userId, false),
    }),
    [members, userId],
  );
}

/** The backend: the fixture's stand-in in the lab, else Tasks, Chat and the spine. */
function useWorkPort(a: UseV4WorkArgs): V4WorkPort | null {
  const { assignable: teammates, people } = useTeammates();
  const ws = useContext(WorkspaceContext);
  const workspaceId = ws?.selectedWorkspaceId ?? null;
  const [fixture, setFixture] = useState<V4WorkPort | null>(null);
  useEffect(() => {
    if (!a.enabled || !a.fixture) return;
    let live = true;
    void import("../testing/v4-work-world").then(
      (m) => live && setFixture(m.createFixtureWork(mailFixtureScenario())),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [a.enabled, a.fixture]);
  const { spine } = a;
  const real = useMemo(
    () =>
      spine
        ? createRuntimeWork({
            spine,
            chat: getRuntime()?.chat ?? null,
            workspaceId,
            teammates,
            people,
          })
        : null,
    [spine, workspaceId, teammates, people],
  );
  if (!a.enabled) return null;
  return a.fixture ? fixture : real;
}

/** "9:12" today, else "Mon" or "20 Nov". */
function whenOf(ms: number, nowMs: number): string {
  return new Date(ms).toDateString() === new Date(nowMs).toDateString()
    ? clockOf(ms)
    : dayLabel(ms, nowMs);
}

/** A native drag suppresses mouse and pointer events; one this long after the last
 *  dragover means the drag is over (its row went away mid-drag, so no dragend came). */
const DRAG_QUIET_MS = 250;

/**
 * The drag's pointer and its end, while rows are dragged; a closed panel opens for it,
 * without becoming the view the panel remembers (nor counting as a view you picked).
 * The drag ends on a drop or dragend, and also on what still arrives when the dragged
 * row unmounted mid-drag: a pointer release or move, the window losing focus, or Esc.
 */
export function useDragWatch(store: MailStore, dragging: boolean) {
  const opened = useRef(false);
  useEffect(() => {
    if (!dragging) return;
    if (store.getState().panel === null) {
      opened.current = true;
      store.setState({ panel: "details" });
    }
    let lastOver = 0;
    const move = (e: DragEvent) => {
      lastOver = Date.now();
      moveV4Drag(e.clientX, e.clientY);
    };
    // After the target's own drop handler, so it still reads the ids.
    const end = () => setTimeout(endV4Drag, 0);
    const pointer = () => {
      if (lastOver > 0 && Date.now() - lastOver > DRAG_QUIET_MS) end();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") end();
    };
    window.addEventListener("dragover", move);
    window.addEventListener("drop", end);
    window.addEventListener("dragend", end);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointermove", pointer);
    window.addEventListener("blur", end);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("dragover", move);
      window.removeEventListener("drop", end);
      window.removeEventListener("dragend", end);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointermove", pointer);
      window.removeEventListener("blur", end);
      window.removeEventListener("keydown", key);
      if (opened.current) {
        opened.current = false;
        if (store.getState().panel === "details") store.setState({ panel: null });
      }
    };
  }, [dragging, store]);
}

/** The dragged email's own links, when it isn't the open one (its targets are its own). */
function useDraggedLinks(
  spine: MailSpineCommands | null,
  threadId: string | null,
): readonly MailThreadLink[] {
  const [got, setGot] = useState<{ threadId: string; links: readonly MailThreadLink[] } | null>(
    null,
  );
  useEffect(() => {
    if (!spine || !threadId) return;
    let live = true;
    void spine.linksFor(threadId).then(
      (links) => live && setGot({ threadId, links }),
      () => live && setGot({ threadId, links: [] }),
    );
    return () => {
      live = false;
    };
  }, [spine, threadId]);
  return got && got.threadId === threadId ? got.links : NO_LINKS;
}

const NO_LINKS: readonly MailThreadLink[] = [];

/** The real panel's chat target: the channel linked to the email's project or client. */
function useDragChannels(port: V4WorkPort | null, drag: V4Drag | null) {
  const [channels, setChannels] = useState<
    Awaited<ReturnType<NonNullable<V4WorkPort["channels"]>>>
  >([]);
  useEffect(() => {
    if (!port?.channels || drag === null) return;
    let live = true;
    void port.channels().then((c) => live && setChannels(c));
    return () => {
      live = false;
    };
  }, [port, drag]);
  return channels;
}

/** Which dragged email the drop panel is for, and whether the open email's person is its. */
function draggedEmail(drag: V4Drag | null, a: UseV4WorkArgs) {
  const { person } = a;
  // The panel's email when it is among the dragged rows, else the one grabbed.
  const dragFor = drag && a.threadId && drag.ids.includes(a.threadId) ? a.threadId : drag?.ids[0];
  const followsOpen = !!dragFor && dragFor === a.threadId;
  // The open email's person (their contact, their open task) only when the dragged email
  // is from them too.
  const dragRow = drag?.rows?.find((r) => r.threadId === dragFor) ?? null;
  const dragSender = dragRow ? senderOfRow(dragRow, a.selfAddresses) : null;
  const samePerson =
    followsOpen ||
    (!!person && !!dragSender && dragSender.email.toLowerCase() === person.email.toLowerCase());
  return { dragFor, followsOpen, samePerson };
}

/** Where the dragged emails can drop: their links, the person's contact and task, a channel. */
function useDropTargets(a: UseV4WorkArgs, port: V4WorkPort | null, drag: V4Drag | null) {
  const channels = useDragChannels(port, drag);
  const { person } = a;
  const { dragFor, followsOpen, samePerson } = draggedEmail(drag, a);
  const draggedLinks = useDraggedLinks(a.spine, drag && !followsOpen ? (dragFor ?? null) : null);
  return (
    (dragFor ? port?.dropTargets?.(dragFor) : null) ??
    dropTargetsFrom({
      links: followsOpen ? a.linked : draggedLinks,
      contact: samePerson && person?.contactId ? { id: person.contactId, name: person.name } : null,
      openTask: samePerson ? (person?.openWork[0] ?? null) : null,
      channels,
    })
  );
}

type SheetCtx = {
  port: V4WorkPort;
  selfAddresses: readonly string[];
  nowMs: number;
  close: () => void;
  userId: string | null;
  workspaceId: string | null;
};

function assignSheet(sheet: Extract<Sheet, { kind: "assign" }>, c: SheetCtx) {
  const { port, close, userId, workspaceId } = c;
  const sender = senderOfRow(sheet.row, c.selfAddresses);
  return (
    <V4AssignSheet
      key={sheet.row.threadId}
      teammates={sheet.teammates}
      sender={firstName(sender?.name || sender?.email || "them")}
      excerpt={sheet.excerpt}
      today={new Date(c.nowMs)}
      onClose={close}
      onAssign={async (input) => {
        const undo = await port.assign(sheet.row, input);
        const id = sheet.row.threadId;
        const name = firstName(input.to.name);
        markAssigned(userId, id, name, workspaceId);
        bumpThreadLinks();
        close();
        // You made the task, so you can take it back (Tasks keeps it in your sight).
        undoToast(`Assigned to ${name}`, {
          id: "mail-assigned",
          onUndo: () =>
            void undo().then(
              () => (unmarkAssigned(id, userId, workspaceId), bumpThreadLinks()),
              () => toast.error("Couldn't take it back.", { id: "mail-assigned" }),
            ),
        });
      }}
    />
  );
}

function chatSheet(sheet: Extract<Sheet, { kind: "chat" }>, c: SheetCtx) {
  const { port, close } = c;
  const first = sheet.rows[0] as MailThreadRow;
  const sender = senderOfRow(first, c.selfAddresses);
  return (
    <V4DiscussSheet
      places={sheet.places}
      place={sheet.place}
      card={{
        sender: sender?.name || sender?.email || "",
        when: whenOf(first.lastDateMs, c.nowMs),
        title: emailsLabel(sheet.rows),
      }}
      excerpt={sheet.excerpt}
      onClose={close}
      onPost={async (input) => {
        const senders = sheet.rows.map((r) => {
          const s = senderOfRow(r, c.selfAddresses);
          return s?.name || s?.email || "";
        });
        await port.post(sheet.rows, { ...input, senders });
        close();
        toast(`Posted to ${input.to.name}`, { id: "mail-posted" });
      }}
    />
  );
}

/** The open Assign or Discuss in chat sheet, if any. */
function sheetNode(sheet: Sheet | null, c: Omit<SheetCtx, "port"> & { port: V4WorkPort | null }) {
  const { port } = c;
  if (!sheet || !port) return null;
  return sheet.kind === "assign"
    ? assignSheet(sheet, { ...c, port })
    : chatSheet(sheet, { ...c, port });
}

export function useV4Work(a: UseV4WorkArgs) {
  const port = useWorkPort(a);
  const { userId } = useAuth();
  const workspaceId = useContext(WorkspaceContext)?.selectedWorkspaceId ?? null;
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const drag = useV4Drag();
  useDragWatch(a.store, a.enabled && drag !== null);
  const { spine, row } = a;

  // Quick capture offers the focused email (2a:bar-capture, AC52): linked only if clicked.
  const source = useMemo<CaptureSource | null>(
    () =>
      a.enabled && row
        ? {
            kind: "email",
            label: shortSubject(row.subject),
            offer: true,
            ...(spine ? { resolve: () => spine.refFor({ ...row, snippet: "" }) } : {}),
          }
        : null,
    [a.enabled, row, spine],
  );
  useCaptureSource(source);

  const excerptFor = (threadId: string) => (threadId === a.threadId ? readerExcerpt(threadId) : "");

  const rowsOf = async (ids: readonly string[]) =>
    (await Promise.all(ids.map((id) => a.rowOf(id)))).filter((r): r is MailThreadRow => !!r);

  const openAssign = async (threadId: string) => {
    if (!port) return;
    const excerpt = excerptFor(threadId);
    const [found, teammates] = await Promise.all([a.rowOf(threadId), port.teammates()]);
    if (found) setSheet({ kind: "assign", row: found, excerpt, teammates });
  };

  const chatTarget = (targets: readonly V4DropTarget[]) =>
    targets.find((t) => t.kind === "chat")?.place?.id ?? null;

  const openChat = async (ids: readonly string[], place: string | null, excerpt: string) => {
    if (!port) return;
    const [rows, places] = await Promise.all([rowsOf(ids), port.places()]);
    const first = rows[0];
    if (!first) return;
    const at = place ?? port.placeFor?.(first) ?? chatTarget(targets);
    setSheet({ kind: "chat", rows, excerpt, places, place: at });
  };

  const targets = useDropTargets(a, port, drag);

  const onDrop = (target: V4DropTarget) => {
    const ids = drag?.ids ?? [];
    if (!port || ids.length === 0) return;
    endV4Drag();
    // A drop on a channel always asks first; nothing posts by itself (61 a).
    if (target.kind === "chat") return void openChat(ids, target.place?.id ?? null, "");
    const run = () =>
      void rowsOf(ids).then(async (rows) => {
        try {
          const res = await port.link(rows, target);
          const { undo, failed } = res;
          const linked = res.linked ?? rows.length - failed;
          bumpThreadLinks();
          // Every email already linked there: nothing new, so nothing to undo.
          if (linked === 0 && failed === 0)
            return void toast("Already linked", { id: "mail-linked" });
          if (linked === 0) throw new Error("nothing linked");
          undoToast(linkedToast(linked, target.label, failed), {
            id: "mail-linked",
            onUndo: () => void undo().then(bumpThreadLinks, () => {}),
          });
        } catch {
          toast.error("Couldn't link. Try again in a moment.", {
            id: "mail-linked",
            action: { label: "Retry", onClick: run },
          });
        }
      });
    run();
  };

  /** ⇧D and @ (the keys, the toolbar's ⋯ and the bar); true when it took the key. */
  const onKey = (intent: MailKeyId, threadIds: string[]): boolean => {
    if (!a.enabled || !port || threadIds.length === 0) return false;
    if (intent === "email.assign" && threadIds[0]) {
      void openAssign(threadIds[0]);
      return true;
    }
    if (intent === "email.discuss") {
      const excerpt = threadIds.length === 1 && threadIds[0] ? excerptFor(threadIds[0]) : "";
      void openChat(threadIds, null, excerpt);
      return true;
    }
    return false;
  };

  const node = sheetNode(sheet, {
    port,
    selfAddresses: a.selfAddresses,
    nowMs: a.now(),
    close: () => setSheet(null),
    userId,
    workspaceId,
  });

  const sheets = (
    <>
      {node}
      <V4DragGhost drag={drag} />
    </>
  );
  const dropBody = drag && port ? <V4DropPanel targets={targets} onDrop={onDrop} /> : null;
  return { sheets, onKey, dropBody };
}
