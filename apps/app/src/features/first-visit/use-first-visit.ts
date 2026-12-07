// A module page's first-visit modal (AO-10): when it opens by itself, and
// Help's "Show me around". The rules are first-visit.ts; the modal is
// first-visit-modal.tsx. Each module page mounts this, so a module can hold
// the decision until its own facts are in (Tasks waits for its tasks).

import { useCallback, useEffect, useRef, useState } from "react";

import {
  type FirstVisitModule,
  usePreferencesReady,
  usePreferencesValue,
} from "../../lib/preferences";
import {
  consumeOpenIntent,
  consumeShowMeAroundRequest,
  FIRST_VISIT_INTENT_EVENT,
  firstVisitDecision,
  firstVisitSeenAt,
  hasOpenIntent,
  markFirstVisitSeen,
  SHOW_ME_AROUND_EVENT,
} from "./first-visit";

export type FirstVisitState = {
  open: boolean;
  /** The highlight shown, from 0. */
  index: number;
  setIndex: (index: number) => void;
  /** Skip, Esc or Done: closed for good. */
  close: () => void;
  /** Open again at the first highlight ("Show me around"). */
  reopen: () => void;
};

export function useFirstVisit(
  module: FirstVisitModule,
  {
    userId,
    moduleReady = true,
    experienced = false,
    onFirstShow,
    onSkip,
  }: {
    userId: string | null;
    moduleReady?: boolean;
    experienced?: boolean;
    /** The modal opened by itself (not from Help). */
    onFirstShow?: () => void;
    /** Decided without showing it: the person already uses the module. */
    onSkip?: () => void;
  },
): FirstVisitState {
  const prefsReady = usePreferencesReady(userId);
  const seen = !!firstVisitSeenAt(usePreferencesValue(), module);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  // An on-purpose open to decide: noted before this page mounted, or since.
  const [pending, setPending] = useState(() => hasOpenIntent(module));

  const firstShowRef = useRef(onFirstShow);
  const skipRef = useRef(onSkip);
  useEffect(() => {
    firstShowRef.current = onFirstShow;
    skipRef.current = onSkip;
  });

  useEffect(() => {
    const onIntent = (event: Event) => {
      if ((event as CustomEvent<FirstVisitModule>).detail === module) setPending(true);
    };
    window.addEventListener(FIRST_VISIT_INTENT_EVENT, onIntent);
    return () => window.removeEventListener(FIRST_VISIT_INTENT_EVENT, onIntent);
  }, [module]);

  useEffect(() => {
    if (!pending) return;
    // It lapsed (the address went elsewhere first).
    if (!hasOpenIntent(module)) {
      setPending(false);
      return;
    }
    const decision = firstVisitDecision({ prefsReady, moduleReady, seen, experienced });
    if (decision === "wait") return;
    consumeOpenIntent(module);
    setPending(false);
    if (decision === "none") return;
    // Seen the moment it shows: a reload mid-way doesn't bring it back.
    markFirstVisitSeen(module);
    if (decision === "skip") {
      skipRef.current?.();
      return;
    }
    setIndex(0);
    setOpen(true);
    firstShowRef.current?.();
  }, [pending, module, prefsReady, moduleReady, seen, experienced]);

  const reopen = useCallback(() => {
    setIndex(0);
    setOpen(true);
  }, []);

  // Help → "Show me around", from this page or before it mounted.
  useEffect(() => {
    if (consumeShowMeAroundRequest(module)) reopen();
    const onRequest = (event: Event) => {
      if ((event as CustomEvent<FirstVisitModule>).detail !== module) return;
      consumeShowMeAroundRequest(module);
      reopen();
    };
    window.addEventListener(SHOW_ME_AROUND_EVENT, onRequest);
    return () => window.removeEventListener(SHOW_ME_AROUND_EVENT, onRequest);
  }, [module, reopen]);

  const close = useCallback(() => {
    markFirstVisitSeen(module);
    setOpen(false);
  }, [module]);

  return { open, index, setIndex, close, reopen };
}
