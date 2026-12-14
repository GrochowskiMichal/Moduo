// The time report sheet's code (period, rows, PDF and CSV export) loads the
// first time a report opens, so it stays out of the first-load bundle (`bun
// run size`). Its rows come from the server, so it never worked offline anyway.

import { type ComponentProps, lazy, Suspense, useState } from "react";

import type { TimeReportSheet } from "./time-report-sheet";

const Sheet = lazy(() =>
  import("./time-report-sheet").then((m) => ({ default: m.TimeReportSheet })),
);

export function LazyTimeReportSheet(props: ComponentProps<typeof TimeReportSheet>) {
  // Mounted from the first open on, so later opens and closes animate as before.
  const [opened, setOpened] = useState(props.open);
  if (props.open && !opened) setOpened(true);
  if (!opened) return null;
  return (
    <Suspense fallback={null}>
      <Sheet {...props} />
    </Suspense>
  );
}
