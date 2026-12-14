/** The app's one source of page lifecycle events (focus, online, offline, shown,
 * hidden). Every module that catches up hears them from here, so the window
 * gets one listener per event however many modules listen, and they all hear
 * the same thing at the same moment. */

export type LifecycleEvent = "focus" | "online" | "offline" | "visible" | "hidden";

const sources = new Set<{ fn: (event: LifecycleEvent) => void }>();

// Shut while nobody is signed in (DP-2): no catch-ups without a session.
let open = true;

/** Open or shut the source; the conductor shuts it while nobody is signed in. */
export function setLifecycleOpen(on: boolean): void {
  open = on;
}

function emit(event: LifecycleEvent): void {
  if (!open) return;
  for (const source of [...sources]) {
    try {
      source.fn(event);
    } catch (e) {
      console.error(e);
    }
  }
}

const onFocus = () => emit("focus");
const onOnline = () => emit("online");
const onOffline = () => emit("offline");
const onVisibility = () => emit(pageHidden() ? "hidden" : "visible");

function listen(on: boolean): void {
  const method = on ? "addEventListener" : "removeEventListener";
  if (typeof window !== "undefined") {
    window[method]("focus", onFocus);
    window[method]("online", onOnline);
    window[method]("offline", onOffline);
  }
  if (typeof document !== "undefined") document[method]("visibilitychange", onVisibility);
}

/** Hear every lifecycle event until the returned function is called. */
export function onLifecycle(fn: (event: LifecycleEvent) => void): () => void {
  const source = { fn };
  if (sources.size === 0) listen(true);
  sources.add(source);
  return () => {
    if (!sources.delete(source)) return;
    if (sources.size === 0) listen(false);
  };
}

/** Whether the page is in the background (another tab, minimised). */
export function pageHidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}
