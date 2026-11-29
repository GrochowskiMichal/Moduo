// Mail's keys in the frame's three-column grid (#keys-sheet, #settings-keys): each group's
// title, then a key cap beside what it does. Shared by the ? sheet and Settings → Keyboard.

import { Fragment } from "react";

import { Kbd } from "@/components/ui/kbd";

import type { KeyGroup } from "./keys-sheet-model";

export function MailKeyGrid({ groups }: { groups: KeyGroup[] }) {
  return (
    <div className="grid grid-cols-3 gap-x-6 gap-y-4" data-mail-key-grid>
      {groups.map((g) => (
        <section key={g.title} aria-label={g.title} className="flex min-w-0 flex-col gap-1.5">
          <h3 className="text-xs font-semibold text-muted-foreground">{g.title}</h3>
          <dl className="grid grid-cols-[max-content_1fr] items-center gap-x-2.5 gap-y-1.5 text-sm">
            {g.rows.map((row) => (
              <Fragment key={`${row.label} ${row.keys.join(" ")}`}>
                <dt className="flex items-center gap-1 text-xs text-muted-foreground">
                  {row.keys.map((k, n) => (
                    <Fragment key={k}>
                      {n > 0 && row.pair ? "/" : null}
                      <Kbd>{k}</Kbd>
                    </Fragment>
                  ))}
                </dt>
                <dd className="min-w-0 text-foreground">{row.label}</dd>
              </Fragment>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
