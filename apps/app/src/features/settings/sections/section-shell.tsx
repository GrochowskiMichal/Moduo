import type { ReactNode } from "react";

import { cn } from "../../../lib/utils";

type Props = {
  title: string;
  description?: string;
  /** A control beside the title (a section's main action). */
  action?: ReactNode;
  className?: string;
  children: ReactNode;
};

export function SettingsSectionShell({ title, description, action, className, children }: Props) {
  return (
    <div className={cn("mx-auto flex w-full max-w-3xl flex-col gap-6", className)}>
      <header className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="font-display text-2xl text-foreground">{title}</h2>
          {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </header>
      {children}
    </div>
  );
}
