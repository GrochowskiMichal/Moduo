// The page's compose port and session (MR-11): the port comes from the prop, then the
// provider's (the fixture's), then the runtime's (desktop). Sends that mark the
// conversation Done go through the shell, so the list advances like `e`.

import { useMemo, useSyncExternalStore } from "react";

import { getRuntime } from "@/lib/runtime";
import type { MailComposeEngine } from "@/lib/runtime.types.mail-compose";

import { useBundleHold } from "../../updater/bundle-holds";
import { type ComposeDeps, type ComposeSession, createComposeSession } from "../compose/session";
import type { MailStore } from "../store/mail-store";
import { useMailStore } from "../store/use-mail-store";
import type { MailShellApi } from "./mail-shell";

/** The compose port (prop wins over the runtime) and its session. */
export function useComposeSession(
  compose: MailComposeEngine | null | undefined,
  store: MailStore,
  shell: { current: MailShellApi | null },
  engine: ReturnType<MailStore["getState"]>["engine"],
  sent: { current: ComposeDeps["showSent"] },
  /** Mail v4's Send later confirmation (MV4-7). */
  scheduled?: { current: ComposeDeps["showScheduled"] },
) {
  // The prop wins, then the provider's (the fixture's), then the runtime's (desktop).
  const provided = useMailStore((s) => s.compose, store);
  const port = compose === undefined ? (provided ?? getRuntime()?.email?.compose ?? null) : compose;
  const deps = useMemo(
    () =>
      port
        ? ({
            port,
            settings: () => {
              const b = store.getState().behavior;
              return { undoSeconds: b.undoSendSeconds, doneOnSend: b.doneOnSend };
            },
            // Through the shell: a send that takes the thread out of the view advances
            // like `e`, and undoing the send brings it back (specs/mail-improve.md AC12).
            markDone: async (threadId) => {
              const entry = await shell.current?.act("done", [threadId], undefined, {
                quiet: true,
              });
              return entry ? () => shell.current?.undo(entry) ?? Promise.resolve() : undefined;
            },
            onReopen: (threadId) => shell.current?.open(threadId),
            setFollowUp: engine?.setFollowUp
              ? (threadId, dueMs) => engine.setFollowUp!(threadId, dueMs)
              : undefined,
            // The conversation's reminder before a send sets one, so taking it back restores it.
            followUpOf: engine ? (threadId) => followUpOf(engine, threadId) : undefined,
            // The undo-send toast (spec §5): the page fills it (it knows names and the clock).
            showSent: (handle, actions, info) => sent.current?.(handle, actions, info),
            showScheduled: (handle, actions) => scheduled?.current?.(handle, actions),
          } satisfies ComposeDeps)
        : null,
    [port, store, shell, engine, sent, scheduled],
  );
  const session = useMemo(() => (deps ? createComposeSession(deps) : null), [deps]);
  useComposeHold(session);
  return { port, session, deps };
}

/** A conversation's follow-up reminder now (null for none): read without opening it. */
async function followUpOf(
  engine: NonNullable<ReturnType<MailStore["getState"]>["engine"]>,
  threadId: string,
): Promise<number | null> {
  if (engine.rowsFor) {
    const [row] = await engine.rowsFor([threadId]);
    return row?.followUpAtMs ?? null;
  }
  const page = await engine.listThreads({ view: { kind: "followups" }, limit: 500 });
  return page.rows.find((r) => r.threadId === threadId)?.followUpAtMs ?? null;
}

const noComposeSession = () => () => {};

/** No UI bundle reload while a compose is open (SF-5, AC12). Mail v4's popped-out
 *  draft is a second session: it holds too (`use-v4-page-composer.tsx`). */
export function useComposeHold(session: ComposeSession | null) {
  const composing = useSyncExternalStore(
    session?.subscribe ?? noComposeSession,
    () => session?.active != null,
  );
  useBundleHold("compose", composing);
}
