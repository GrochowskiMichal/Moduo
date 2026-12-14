// Which reply a reply chain opens at (chat fixes D, batch A's leftover): one a
// link, a hit or a jump named, only when the chain was opened for it. "N
// replies ›" (and the Reply chains list) open the chain at its newest reply,
// even while the link still names an old reply in it (`m` stays in the link
// after it lands). Split out of `chat-screen.tsx` (size ratchet).

import { useCallback, useState } from "react";

export type ChainFocus = {
  /** A chain was opened: for this reply in it (a link, a hit, a jump), or for none. */
  note: (rootId: string, replyId?: string | null) => void;
  /** The reply this chain opens at, if it was opened for one. */
  focusFor: (rootId: string) => string | null;
};

export function useChainFocus(): ChainFocus {
  const [focus, setFocus] = useState<{ rootId: string; id: string } | null>(null);
  const note = useCallback(
    (rootId: string, replyId?: string | null) => setFocus(replyId ? { rootId, id: replyId } : null),
    [],
  );
  const focusFor = (rootId: string) => (focus?.rootId === rootId ? focus.id : null);
  return { note, focusFor };
}
