// HW-45 — Quick capture (W31), pure: which layout a tile draws, the words
// under the field and on the button, what the capture bar opens with, and the
// toast after a capture. Frames: the studio's `captureW` (studio-group4.js).
//
//   button  under 200 px wide (a 1×1 below the 1920 window): a round plus and
//           "Capture"; it opens the capture bar (H14), with "To <where>" from
//           110 px tall inside.
//   field   from 200 px wide (every 2×1, a 1×1 from the 1920 window): type and
//           Enter adds; the bottom line says where it goes, the Enter key from
//           300 px wide inside, and the send button.
//
// Where it goes is HW-6's `captureTarget` (engine/page-scope.ts): a project's
// page into the project, a client's into their one open project, a tag's page
// into your Inbox tagged, anything else your Inbox.

import type { CaptureRequest } from "@/lib/capture-registry";

import type { CaptureTarget } from "./engine/page-scope";
import type { TileBox } from "./kit/fit";

/** Under this tile width (px) Quick capture is the button (the studio's `tw < 200`). */
export const BUTTON_MAX_W = 200;
/** The button's "To <where>" line shows from this inner height (px). */
export const BUTTON_WHERE_MIN_H = 110;
/** The field's Enter key shows from this inner width (px). */
export const ENTER_KEY_MIN_W = 300;

export type CaptureLayout = "button" | "field";

export function captureLayout(box: TileBox): CaptureLayout {
  return box.width < BUTTON_MAX_W ? "button" : "field";
}

/** Where a capture lands, in words: the project, else your Inbox. */
export function captureWhere(target: CaptureTarget | null): string {
  return target?.bucketId ? target.label || "Inbox" : "Inbox";
}

/** The line under the field and on the button: "To Northwind", "To Inbox, tagged q1". */
export function captureToLine(target: CaptureTarget | null): string {
  const to = `To ${captureWhere(target)}`;
  return target?.tagId && target.label ? `${to}, tagged ${target.label}` : to;
}

/**
 * What the capture bar opens with from the button: the page's project as its
 * destination, a tag's page with the tag, else nothing (your Inbox, as ⌘⇧K).
 */
export function captureRequest(target: CaptureTarget | null): CaptureRequest | undefined {
  if (target?.bucketId) return { destination: { projectId: target.bucketId } };
  if (target?.tagId) return { seed: { tagIds: [target.tagId] } };
  return undefined;
}

/** The toast after a capture (HW-6): where it went, and a tag an offline capture couldn't carry. */
export function capturedLine(target: CaptureTarget | null, queued: boolean): string {
  const where = captureWhere(target);
  if (!queued) return `Added to ${where}`;
  return target?.tagId
    ? `Waiting to sync, ${where}, without the ${target.label} tag`
    : `Waiting to sync, ${where}`;
}
