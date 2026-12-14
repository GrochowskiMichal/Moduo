// A module page's first-visit modal in one line (AO-10): `<FirstVisit
// module="calendar" userId={userId} />`. Tasks holds its decision for its own
// facts, so it uses useFirstVisit and FirstVisitModal itself.

import type { FirstVisitModule } from "../../lib/preferences";
import { FirstVisitModal } from "./first-visit-modal";
import { firstVisitEntry } from "./registry";
import { useFirstVisit } from "./use-first-visit";

function FirstVisitFor({ module, userId }: { module: FirstVisitModule; userId: string | null }) {
  const visit = useFirstVisit(module, { userId });
  const entry = firstVisitEntry(module);
  if (!entry) return null;
  return (
    <FirstVisitModal
      entry={entry}
      open={visit.open}
      index={visit.index}
      onIndexChange={visit.setIndex}
      onClose={visit.close}
    />
  );
}

export function FirstVisit({
  module,
  userId,
}: {
  module: FirstVisitModule;
  userId: string | null;
}) {
  // A module without content has no modal, and never stamps itself seen.
  if (!firstVisitEntry(module)) return null;
  return <FirstVisitFor module={module} userId={userId} />;
}
