// The cloud email tissue (AC15): the `email_refs` a person snoozed, set a
// follow-up on or linked, read through `runtime.email.listModule`. This is all
// the web shows of mail; the desktop inbox runs on the rebuilt engine (MR-16).

import { useEffect, useMemo, useState } from "react";

import { READ_CAPS } from "../../../lib/paged-select";
import type { EmailThreadRef, ModuoRuntime } from "../../../lib/runtime.types";
import { isAwaitingFollowUp } from "../refs";

export type EmailTissue = {
  loading: boolean;
  /** True only when every ref was read: loaded, not failed, under the read cap. Until
   *  then nobody can tell a new ref from an old one (so an Undo never removes one). */
  complete: boolean;
  /** The read failed: the refs are unknown, not empty (the page says it couldn't load). */
  failed: boolean;
  tissueRefs: EmailThreadRef[];
  snoozed: EmailThreadRef[];
  followUps: EmailThreadRef[];
};

export function useEmailTissue(
  runtime: ModuoRuntime | null,
  workspaceId: string | null,
): EmailTissue {
  const [tissueRefs, setTissueRefs] = useState<EmailThreadRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [complete, setComplete] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!runtime || !workspaceId) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setComplete(false);
    setFailed(false);
    runtime.email
      .listModule(workspaceId)
      .then((bundle) => {
        if (!active) return;
        const refs = bundle.refs ?? [];
        setTissueRefs(refs);
        setComplete(refs.length < READ_CAPS.emailRefs);
      })
      .catch(() => {
        // Best-effort: the refs stay empty, and `failed` says they're unknown, not none.
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [runtime, workspaceId]);

  const snoozed = useMemo(() => tissueRefs.filter((r) => r.isSnoozed), [tissueRefs]);
  const followUps = useMemo(() => tissueRefs.filter(isAwaitingFollowUp), [tissueRefs]);
  return { loading, complete, failed, tissueRefs, snoozed, followUps };
}
