// The `?` legend, generated from the hotkey registry (AC42).

import { Fragment, lazy, Suspense, useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { isMacPlatform } from "@/lib/hotkeys/use-app-hotkeys";

import { mailLegend, type MailLegendGroup } from "../keys";
import { readMailV4 } from "../v4/flag";

/** Mail v4's sheet (#keys-sheet, MV4-12b), its own chunk, fetched on the first `?`. */
const MailKeysSheet = lazy(() =>
  import("../v4/keys-sheet").then((m) => ({ default: m.MailKeysSheet })),
);

function LegendGroup({ group }: { group: MailLegendGroup }) {
  return (
    <section aria-label={group.title} className="flex flex-col gap-1.5">
      <h3 className="text-xs font-medium text-muted-foreground">{group.title}</h3>
      <dl className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1">
        {group.rows.map((row) => (
          <div key={row.label} className="col-span-2 grid grid-cols-subgrid items-center">
            <dt className="text-sm text-foreground">{row.label}</dt>
            <dd className="flex items-center justify-end gap-1 text-xs text-muted-foreground">
              {row.keys.map((k, i) => (
                <Fragment key={k}>
                  {i > 0 && row.or ? " or " : null}
                  <Kbd>{k}</Kbd>
                </Fragment>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

type LegendProps = { open: boolean; onOpenChange: (o: boolean) => void };

/** The `?` sheet: Mail v4's (#keys-sheet) with the flag on, else today's. */
export function MailLegendDialog(props: LegendProps) {
  // Fetched on the first `?`, then kept, so it closes as a dialog does.
  const [asked, setAsked] = useState(false);
  if (props.open && !asked) setAsked(true);
  if (!readMailV4()) return <MailLegendToday {...props} />;
  if (!asked && !props.open) return null;
  return (
    <Suspense fallback={null}>
      <MailKeysSheet {...props} />
    </Suspense>
  );
}

/** Today's `?` sheet (specs/mail-v3.md §7): three columns, Move, Act and Connect. */
function MailLegendToday({ open, onOpenChange }: LegendProps) {
  const groups = mailLegend(isMacPlatform(), false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>Mail keys</DialogTitle>
          <DialogDescription>Triage without the mouse.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-3 gap-x-6">
          {([0, 1, 2] as const).map((column) => (
            <div key={column} className="flex flex-col gap-4">
              {groups
                .filter((g) => g.column === column)
                .map((g) => (
                  <LegendGroup key={g.title} group={g} />
                ))}
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
