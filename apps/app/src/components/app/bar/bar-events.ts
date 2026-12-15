// Opening the one bar from anywhere (SN-3): the top bar's Search and New, ⌘N, and later the
// Home pages. ⌘K and the palette's own event (Mail's `/`, a saved search) reach the bar
// through the palette's paths while the search-and-new flag is on.

import type { CaptureRequest } from "../../../lib/capture-registry";
import type { BarModuleId, BarVerb } from "./scope";

export const BAR_OPEN_EVENT = "moduo:bar:open";

export type OpenBarOptions = {
  verb: BarVerb;
  /** Scope to this module instead of "here". */
  scope?: BarModuleId;
  query?: string;
  /** New from an opener (a module's "+ New", chat's "Make a task"): where, from what (SN-8). */
  request?: CaptureRequest;
};

export function dispatchOpenBar(opts: OpenBarOptions): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(BAR_OPEN_EVENT, { detail: opts }));
}
