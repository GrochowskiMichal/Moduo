import type { ReactNode } from "react";

import { Eyebrow } from "../../../components/ui/eyebrow";
import { cn } from "../../../lib/utils";

type Props = {
  title: string;
  description?: string;
  htmlFor?: string;
  /** A small qualifier shown next to the title, e.g. "This device" for
   *  per-device settings that don't sync across your devices. */
  tag?: string;
  /** A control on the title line's right, e.g. Surface's Match system switch. */
  action?: ReactNode;
  className?: string;
  children: ReactNode;
};

export function AppearancePickerRow({
  title,
  description,
  htmlFor,
  tag,
  action,
  className,
  children,
}: Props) {
  return (
    <div
      data-appearance-row={title}
      className={cn(
        "flex flex-col gap-3 border-b border-border py-5 first:pt-0 last:border-b-0 last:pb-0",
        className,
      )}
    >
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          {htmlFor ? (
            <label htmlFor={htmlFor} className="text-sm font-medium text-foreground">
              {title}
            </label>
          ) : (
            <span className="text-sm font-medium text-foreground">{title}</span>
          )}
          {tag ? (
            <Eyebrow className="rounded-full border border-border px-1.5 py-0.5">{tag}</Eyebrow>
          ) : null}
          {action ? <div className="ml-auto flex items-center">{action}</div> : null}
        </div>
        {description ? <span className="text-xs text-muted-foreground">{description}</span> : null}
      </div>
      {children}
    </div>
  );
}
