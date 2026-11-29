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

import { WorkspaceContext } from "../../workspaces/workspace-context";
import type { MailSpineCommands, MailThreadLink } from "../commands/spine";
import { mailFixtureScenario } from "../engine/behavior";
import type { MailKeyId } from "../keys";
import { showMailPanel } from "../panels/side-panel";
import { bumpThreadLinks } from "../reader/thread-links";
import type { MailStore } from "../store/mail-store";
import { V4AssignSheet } from "./assign-sheet";
import { markAssigned, unmarkAssigned } from "./assigned-marks";
import { V4DiscussSheet } from "./discuss-sheet";
import { endV4Drag, moveV4Drag, useV4Drag } from "./drag-state";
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

/** The workspace's people you can give a task to (everyone active but you). */
function useTeammates(): V4Teammate[] {
  const ws = useContext(WorkspaceContext);
  const { userId } = useAuth();
  const members = ws?.members;
  return useMemo(
    () =>
      (members ?? [])
        .filter((m) => m.isActive && !m.removedAt && m.userId !== userId)
        .map((m) => ({ id: m.userId, name: m.displayName?.trim() || "Teammate" }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [members, userId],
  );
}

/** The backend: the fixture's stand-in in the lab, else Tasks, Chat and the spine. */
function useWorkPort(a: UseV4WorkArgs): V4WorkPort | null {
  const teammates = useTeammates();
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
        ? createRuntimeWork({ spine, chat: getRuntime()?.chat ?? null, workspaceId, teammates })
        : null,
    [spine, workspaceId, teammates],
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

/** The drag's pointer and its end, while rows are dragged; a closed panel opens for it. */
function useDragWatch(store: MailStore, dragging: boolean) {
  const opened = useRef(false);
  useEffect(() => {
    if (!dragging) return;
    if (store.getState().panel === null) {
      opened.current = true;
      showMailPanel(store, "details");
    }
    const move = (e: DragEvent) => moveV4Drag(e.clientX, e.clientY);
    // After the target's own drop handler, so it still reads the ids.
    const end = () => setTimeout(endV4Drag, 0);
    window.addEventListener("dragover", move);
    window.addEventListener("drop", end);
    window.addEventListener("dragend", end);
    return () => {
      window.removeEventListener("dragover", move);
      window.removeEventListener("drop", end);
      window.removeEventListener("dragend", end);
      if (opened.current) {
        opened.current = false;
        store.setState({ panel: null });
      }
    };
  }, [dragging, store]);
}

export function useV4Work(a: UseV4WorkArgs) {
  const port = useWorkPort(a);
  const { userId } = useAuth();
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

  // The real panel's chat target: the channel linked to the email's project or client.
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

  const person = a.person;
  // The panel's email when it is among the dragged rows, else the one grabbed.
  const dragFor = drag && a.threadId && drag.ids.includes(a.threadId) ? a.threadId : drag?.ids[0];
  const targets =
    (dragFor ? port?.dropTargets?.(dragFor) : null) ??
    dropTargetsFrom({
      links: a.linked,
      contact: person?.contactId ? { id: person.contactId, name: person.name } : null,
      openTask: person?.openWork[0] ?? null,
      channels,
    });

  const onDrop = (target: V4DropTarget) => {
    const ids = drag?.ids ?? [];
    if (!port || ids.length === 0) return;
    endV4Drag();
    // A drop on a channel always asks first; nothing posts by itself (61 a).
    if (target.kind === "chat") return void openChat(ids, target.place?.id ?? null, "");
    const run = () =>
      void rowsOf(ids).then(async (rows) => {
        try {
          const { undo, failed } = await port.link(rows, target);
          bumpThreadLinks();
          undoToast(linkedToast(rows.length - failed, target.label, failed), {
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

  const close = () => setSheet(null);
  const nowMs = a.now();
  let node = null;
  if (sheet?.kind === "assign" && port) {
    const sender = senderOfRow(sheet.row, a.selfAddresses);
    node = (
      <V4AssignSheet
        key={sheet.row.threadId}
        teammates={sheet.teammates}
        sender={firstName(sender?.name || sender?.email || "them")}
        excerpt={sheet.excerpt}
        today={new Date(nowMs)}
        onClose={close}
        onAssign={async (input) => {
          const undo = await port.assign(sheet.row, input);
          const id = sheet.row.threadId;
          const name = firstName(input.to.name);
          markAssigned(userId, id, name);
          bumpThreadLinks();
          close();
          // You made the task, so you can take it back (Tasks keeps it in your sight).
          undoToast(`Assigned to ${name}`, {
            id: "mail-assigned",
            onUndo: () =>
              void undo().then(
                () => (unmarkAssigned(id), bumpThreadLinks()),
                () => toast.error("Couldn't take it back.", { id: "mail-assigned" }),
              ),
          });
        }}
      />
    );
  } else if (sheet?.kind === "chat" && port) {
    const first = sheet.rows[0] as MailThreadRow;
    const sender = senderOfRow(first, a.selfAddresses);
    node = (
      <V4DiscussSheet
        places={sheet.places}
        place={sheet.place}
        card={{
          sender: sender?.name || sender?.email || "",
          when: whenOf(first.lastDateMs, nowMs),
          title: emailsLabel(sheet.rows),
        }}
        excerpt={sheet.excerpt}
        onClose={close}
        onPost={async (input) => {
          const senders = sheet.rows.map((r) => {
            const s = senderOfRow(r, a.selfAddresses);
            return s?.name || s?.email || "";
          });
          await port.post(sheet.rows, { ...input, senders });
          close();
          toast(`Posted to ${input.to.name}`, { id: "mail-posted" });
        }}
      />
    );
  }

  const sheets = (
    <>
      {node}
      <V4DragGhost drag={drag} />
    </>
  );
  const dropBody = drag && port ? <V4DropPanel targets={targets} onDrop={onDrop} /> : null;
  return { sheets, onKey, dropBody };
}
