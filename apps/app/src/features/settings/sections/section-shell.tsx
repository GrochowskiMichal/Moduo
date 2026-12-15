import type { ReactNode } from "react";

import { cn } from "../../../lib/utils";

type Props = {
  title: string;
  description?: string;
  /** A control beside the title (a section's main action). */
  action?: ReactNode;
  className?: string;
  /** Controls on the title's row, at its end (Keyboard's preset). */
  actions?: ReactNode;
  children: ReactNode;
};

export function SettingsSectionShell({
  title,
  description,
  action,
  className,
  actions,
  children,
}: Props) {
  const heading = <h2 className="font-display text-2xl text-foreground">{title}</h2>;
  return (
    <div className={cn("mx-auto flex w-full max-w-3xl flex-col gap-6", className)}>
      <header className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {actions ? (
            <div className="flex items-center gap-3">
              {heading}
              <div className="ml-auto flex items-center gap-3">{actions}</div>
            </div>
          ) : (
            heading
          )}
          {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </header>
      {children}
    </div>
  );
}
