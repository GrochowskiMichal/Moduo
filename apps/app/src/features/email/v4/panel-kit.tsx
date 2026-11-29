// The right panel's building blocks in Mail v4 (MV4-5): a view's body, a titled section
// with its quiet count, a row (icon, text, meta) and the one-line banner. The frames'
// `.pbody`, `.psec`, `.prow` and `.pbanner`, on tokens.

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function PanelBody({
  children,
  view,
  className,
}: {
  children: ReactNode;
  /** `data-panel-view`, for tests and the lab. */
  view: string;
  className?: string;
}) {
  return (
    <div className="pane-scroll h-full min-h-0 overflow-y-auto">
      <div data-panel-view={view} className={cn("flex flex-col gap-3.5 px-1 pt-1 pb-3", className)}>
        {children}
      </div>
    </div>
  );
}

export function PanelSection({
  title,
  aside,
  children,
}: {
  title: string;
  /** The count or note at the heading's right ("3", "4 this week"). */
  aside?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-1.5">
      <h4 className="flex items-center gap-1.5 text-xs font-medium text-subtle-foreground">
        {title}
        <span className="flex-1" />
        {aside !== undefined && aside !== null ? (
          <span className="tabular-nums">{aside}</span>
        ) : null}
      </h4>
      {children}
    </section>
  );
}

export function PanelRow({
  icon,
  lead,
  label,
  meta,
  onClick,
  className,
  wrap,
}: {
  icon?: ReactNode;
  /** Before the label: an avatar or a check. */
  lead?: ReactNode;
  label: ReactNode;
  meta?: ReactNode;
  onClick?: () => void;
  className?: string;
  /** The label wraps to a second line instead of cutting off (History's sentences). */
  wrap?: boolean;
}) {
  const body = (
    <>
      {icon ? (
        <span
          className={cn(
            "flex shrink-0 items-center text-muted-foreground [&>svg]:size-icon-sm",
            wrap && "h-5",
          )}
          aria-hidden
        >
          {icon}
        </span>
      ) : null}
      {lead}
      <span className={cn("min-w-0 flex-1 text-left", wrap ? "line-clamp-2" : "truncate")}>
        {label}
      </span>
      {meta !== undefined && meta !== null ? (
        <span
          className={cn(
            "shrink-0 text-xs whitespace-nowrap text-subtle-foreground",
            wrap && "leading-5",
          )}
        >
          {meta}
        </span>
      ) : null}
    </>
  );
  const look = cn(
    "-mx-1 flex min-h-(--row-h-sm) min-w-0 gap-2 rounded-md px-1 py-1 text-sm text-foreground",
    wrap ? "items-start" : "items-center",
    "transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-active",
    className,
  );
  // A lead that is itself a control (a task's check) sits beside the row's button.
  if (onClick && lead)
    return (
      <div className={look}>
        {lead}
        <button
          type="button"
          onClick={onClick}
          className="flex min-w-0 flex-1 items-center gap-2 text-left outline-none"
        >
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {meta !== undefined && meta !== null ? (
            <span className="shrink-0 text-xs whitespace-nowrap text-subtle-foreground">
              {meta}
            </span>
          ) : null}
        </button>
      </div>
    );
  if (onClick)
    return (
      <button type="button" onClick={onClick} className={cn(look, "w-full")}>
        {body}
      </button>
    );
  return <div className={look}>{body}</div>;
}

/** "Offline, showing what's on this computer". */
export function PanelBanner({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div
      role="status"
      className="flex items-center gap-1.5 text-xs text-muted-foreground [&>svg]:size-icon-sm"
    >
      {icon}
      <span>{children}</span>
    </div>
  );
}
