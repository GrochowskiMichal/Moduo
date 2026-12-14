// "The thing you're looking at rides along" (tasks-v3 call 93, AC5.4; TV-U14).
//
// A page with an email, note, event or contact open says so here; the capture
// reads it when it opens. The bar's New (search-and-new call 33 b) offers it as a
// dashed "Link to: …" that links only once clicked, unless the action says "from
// this" (`fromThis`, chat's "Make a task"). The old capture dialog, until SN-14
// removes it, keeps "linked by default" with a removable "From: …" chip, except a
// source marked `offer` (Mail v4's email). Same shape as `create-events.ts`: no
// React state crosses modules, just one current value.

import { useEffect } from "react";

import type { EntityRef } from "./entity-links";

/** A chat message rides along when chat opens the capture for it (T, CV-10). */
export type CaptureSourceKind = "email" | "note" | "event" | "contact" | "message" | "task";

export type CaptureSource = {
  kind: CaptureSourceKind;
  /** What the chip reads after "From:" (a subject, a title, a name). */
  label: string;
  /** The item, when it's already in the registry. */
  ref?: EntityRef;
  /**
   * Makes the item linkable when it isn't yet (an email thread joins the
   * registry on first link). Called once, on create, only if the chip is kept.
   */
  resolve?: () => Promise<EntityRef | null>;
  /** Offered, not linked, in the old capture dialog too (Mail v4's email, 2a:bar-capture). */
  offer?: boolean;
  /**
   * Made "from this" (chat's "Make a task" on a message): it starts linked in the bar's
   * New, where anything else is offered and links only once clicked (33 b).
   */
  fromThis?: boolean;
};

let current: { owner: symbol; source: CaptureSource } | null = null;

/** Say what's open (or nothing). `owner` keeps one page from clearing another's. */
export function setCaptureSource(owner: symbol, source: CaptureSource | null): void {
  if (source) current = { owner, source };
  else if (current?.owner === owner) current = null;
}

/** What's open right now, if anything. */
export function getCaptureSource(): CaptureSource | null {
  return current?.source ?? null;
}

/**
 * A page's open item, kept current while it's mounted. Pass a stable object
 * (memoise it), or null when nothing is open.
 */
export function useCaptureSource(source: CaptureSource | null): void {
  useEffect(() => {
    const owner = Symbol("capture-source");
    setCaptureSource(owner, source);
    return () => setCaptureSource(owner, null);
  }, [source]);
}
