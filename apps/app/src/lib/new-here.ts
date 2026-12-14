// Where ⌘N makes things "here" (specs/search-and-new.md §4.1 item 3, §4.3; SN-8). A module
// page says what its New would file into (Tasks: the project and section you're on, the top
// of Up next, the selected task to link) and the bar reads it when it opens on New. Same
// shape as `capture-source.ts`: no React state crosses modules, one current value each.

import type { CaptureRequest } from "./capture-registry";

type Module = "tasks" | "notes" | "calendar" | "email" | "contacts" | "chat";

const providers = new Map<Module, { owner: symbol; read: () => CaptureRequest | null }>();

/**
 * Say what New files into on this page; returns the clean-up. A later page of the same
 * module replaces it; a clean-up only clears its own.
 */
export function provideNewHere(module: Module, read: () => CaptureRequest | null): () => void {
  const owner = Symbol(module);
  providers.set(module, { owner, read });
  return () => {
    if (providers.get(module)?.owner === owner) providers.delete(module);
  };
}

/** What New files into in `module` right now (null: the type's own default). */
export function newHereFor(module: string): CaptureRequest | null {
  const hit = providers.get(module as Module);
  return hit ? hit.read() : null;
}
