// While rows are dragged (#drag, AC51) the right panel's body turns into "Drop to link":
// the open email's task, project, note, chat channel and contact, each lit while the
// pointer is over it. A drop links every dragged row (a channel opens Discuss in chat
// instead, #drop-channel). The in-page preview follows the pointer with the count, so a
// several-row drag reads "Spring campaign: hero photos… and 1 more". The targets stay
// inside the panel: no strip or rail of their own (the 3×3 rule).

import { CheckSquare, Folder, MessageSquare, NotebookPen, User } from "lucide-react";
import { type ComponentType, useState } from "react";
import { createPortal } from "react-dom";

import { DragOverlaySurface, DROP_TARGET } from "@/components/ui/drag-visuals";
import { cn } from "@/lib/utils";

import { MAIL_THREAD_MIME } from "../ui/mail-page-wiring";
import type { V4Drag } from "./drag-state";
import { PanelBody, PanelRow, PanelSection } from "./panel-kit";
import type { V4DropKind, V4DropTarget } from "./work-port";

const ICON: Record<V4DropKind, ComponentType<{ "aria-hidden"?: boolean }>> = {
  task: CheckSquare,
  project: Folder,
  note: NotebookPen,
  chat: MessageSquare,
  contact: User,
};

/** Lit under the pointer: the app's drop target, as strong as #drag draws it. */
const HOT = cn(DROP_TARGET, "bg-state-selected ring-2 ring-primary hover:bg-state-selected");

const HEADING: Record<V4DropKind, string> = {
  task: "Task",
  project: "Project",
  note: "Note",
  chat: "Chat",
  contact: "Contact",
};

/** A row the drag can land on: lit while the pointer is over it. */
function DropRow({
  target,
  onDrop,
}: {
  target: V4DropTarget;
  onDrop: (target: V4DropTarget) => void;
}) {
  const [hot, setHot] = useState(false);
  const Icon = ICON[target.kind];
  return (
    <div
      data-drop-target={target.kind}
      data-hot={hot ? "true" : undefined}
      onDragEnter={(e) => {
        e.preventDefault();
        setHot(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "link";
        if (!hot) setHot(true);
      }}
      onDragLeave={() => setHot(false)}
      onDrop={(e) => {
        e.preventDefault();
        setHot(false);
        onDrop(target);
      }}
    >
      <PanelRow
        icon={<Icon aria-hidden />}
        label={target.label}
        meta={target.meta || undefined}
        className={cn("ring-1 ring-primary/45 ring-inset", hot && HOT)}
      />
    </div>
  );
}

export function V4DropPanel({
  targets,
  onDrop,
}: {
  targets: readonly V4DropTarget[];
  onDrop: (target: V4DropTarget) => void;
}) {
  return (
    <PanelBody view="drop">
      <p className="text-xs text-muted-foreground">Drop to link</p>
      {targets.length === 0 ? (
        <p className="text-sm text-subtle-foreground">Nothing to link to on this email yet.</p>
      ) : (
        targets.map((t) => (
          <PanelSection key={t.kind} title={HEADING[t.kind]}>
            <DropRow target={t} onDrop={onDrop} />
          </PanelSection>
        ))
      )}
    </PanelBody>
  );
}

/** The preview under the pointer: the count from two rows up, the subject, "and 1 more". */
export function V4DragGhost({ drag }: { drag: V4Drag | null }) {
  if (!drag?.at || typeof document === "undefined") return null;
  const right = drag.at.x > window.innerWidth / 2;
  return createPortal(
    <div
      aria-hidden
      data-mail-drag-ghost
      className={cn(
        "pointer-events-none fixed z-(--z-dialog) max-w-80 -rotate-1",
        // In the window's right half it sits left of the pointer, over the list.
        right && "-translate-x-full",
      )}
      style={{ left: drag.at.x + (right ? -12 : 12), top: drag.at.y + 8 }}
    >
      <DragOverlaySurface count={drag.ids.length} className="px-2.5 py-1.5 text-sm">
        <span className="truncate">{drag.label}</span>
      </DragOverlaySurface>
    </div>,
    document.body,
  );
}

/** A transparent image, so the browser's own drag picture doesn't double the preview. */
let blank: HTMLImageElement | null = null;
function blankImage(): HTMLImageElement | null {
  if (typeof Image === "undefined") return null;
  if (!blank) {
    blank = new Image();
    blank.src = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  }
  return blank;
}

/** Fills a row's dragstart: the first id for today's drops, the in-page preview for v4. */
export function fillDragData(e: React.DragEvent, ids: readonly string[]): void {
  e.dataTransfer.setData(MAIL_THREAD_MIME, ids[0] ?? "");
  e.dataTransfer.effectAllowed = "link";
  const img = blankImage();
  if (img) e.dataTransfer.setDragImage?.(img, 0, 0);
}
