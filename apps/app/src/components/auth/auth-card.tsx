import type * as React from "react";

import { ModuoMark } from "@/components/ui/moduo-mark";
import { cn } from "@/lib/utils";

/**
 * The one card every signed-out and first-run screen sits on (AO-1,
 * specs/auth-onboarding.md AC1; frames in
 * .design/auth-onboarding/prototypes/round-4.html). Built from the Dialog's
 * radius (`rounded-xl`) and the §8b tokens in tokens.css:
 *   - card: --radius-xl corners, --pad-auth-card padding, 24 px between groups;
 *   - context card: same corners, --pad-ctx padding, a tile with concentric
 *     corners (--radius-ctx-tile);
 *   - media: a photo or clip --inset-media inside the card, corners
 *     --radius-media, text below on the card's own edge.
 * Controls inside take --auth-ctrl-h whatever the density setting.
 */

const WIDTH = {
  sm: "w-(--auth-card-w)",
  md: "w-(--auth-card-w-md)",
  lg: "w-(--auth-card-w-lg)",
} as const;

export type AuthCardWidth = keyof typeof WIDTH;

/**
 * The signed-out canvas: cards hang from the same height on every screen. A
 * plain box; the route that mounts it owns the page's landmarks.
 */
export function AuthScreen({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="auth-screen"
      className={cn(
        "flex min-h-dvh flex-col items-center bg-background px-4 pt-(--auth-card-top) pb-12",
        className,
      )}
      {...props}
    />
  );
}

type AuthCardProps = React.ComponentProps<"section"> & {
  width?: AuthCardWidth;
  /** A card led by a photo or clip: the media sits --inset-media inside. */
  media?: boolean;
};

export function AuthCard({ width = "sm", media = false, className, ...props }: AuthCardProps) {
  return (
    <section
      data-slot="auth-card"
      data-media={media || undefined}
      className={cn(
        "flex max-w-full flex-col rounded-xl border border-border bg-card text-card-foreground",
        media ? "gap-0 p-(--inset-media)" : "gap-6 p-(--pad-auth-card)",
        WIDTH[width],
        className,
      )}
      {...props}
    />
  );
}

type AuthCardHeaderProps = Omit<React.ComponentProps<"header">, "title"> & {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** The mark leads every signed-out card; onboarding passes a step bar as `lead` instead. */
  mark?: boolean;
  lead?: React.ReactNode;
  /** h1 on a page of its own; h2 when the card sits over a page with its own title. */
  level?: 1 | 2;
};

export function AuthCardHeader({
  title,
  description,
  mark = true,
  lead,
  level = 1,
  className,
  ...props
}: AuthCardHeaderProps) {
  const Heading = level === 1 ? "h1" : "h2";
  return (
    <header
      data-slot="auth-card-header"
      className={cn("flex flex-col gap-1.5", className)}
      {...props}
    >
      {lead ? <div className="mb-4">{lead}</div> : null}
      {mark ? <ModuoMark aria-hidden className="mb-2 size-10" /> : null}
      <Heading className="font-display text-xl leading-tight text-foreground">{title}</Heading>
      {description ? <p className="text-base text-muted-foreground">{description}</p> : null}
    </header>
  );
}

/** The card's controls: fields, buttons, help lines, 12 px apart. */
export function AuthCardBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="auth-card-body" className={cn("flex flex-col gap-3", className)} {...props} />
  );
}

/** Links and quiet notes under the controls; never the focused control. */
export function AuthCardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="auth-card-footer"
      className={cn("flex flex-col items-start gap-1.5 text-xs text-muted-foreground", className)}
      {...props}
    />
  );
}

/**
 * A quiet text link under the controls ("Use another email", "Change"). A real
 * button, never the focused control on arrival.
 */
export function AuthCardLink({ className, ...props }: React.ComponentProps<"button">) {
  return (
    <button
      data-slot="auth-card-link"
      type="button"
      className={cn(
        "rounded-sm text-xs text-muted-foreground underline decoration-muted-foreground/60 underline-offset-4 outline-none transition-colors duration-(--motion-fade) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

/** A photo or clip, --inset-media inside a `media` card, corners following the card's. */
export function AuthCardMedia({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="auth-card-media"
      className={cn("relative overflow-hidden rounded-(--radius-media) bg-muted", className)}
      {...props}
    />
  );
}

/** What sits under the media: header and controls on the card's own 24 px edge. */
export function AuthCardMediaBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="auth-card-media-body"
      className={cn("flex flex-col gap-6 p-(--pad-media-body)", className)}
      {...props}
    />
  );
}

/**
 * A card with a context card above it. The context card hangs above the main
 * card, so the main card keeps its place whether one is shown or not.
 */
export function AuthStack({
  context,
  children,
  className,
  ...props
}: React.ComponentProps<"div"> & { context?: React.ReactNode }) {
  return (
    <div data-slot="auth-stack" className={cn("relative max-w-full", className)} {...props}>
      {context ? <div className="absolute inset-x-0 bottom-full mb-2">{context}</div> : null}
      {children}
    </div>
  );
}

type ContextCardProps = Omit<React.ComponentProps<"div">, "title"> & {
  /** The tile: a letter, an icon or an app's logo. */
  tile: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
};

/** Names what the screen is about: the app connecting, the workspace, a confirmation. */
export function ContextCard({ tile, title, description, className, ...props }: ContextCardProps) {
  return (
    <div
      data-slot="context-card"
      className={cn(
        "flex items-center gap-3 rounded-xl border border-border bg-card p-(--pad-ctx) text-xs text-muted-foreground",
        className,
      )}
      {...props}
    >
      <span
        data-slot="context-card-tile"
        aria-hidden
        className="grid size-(--ctx-tile) shrink-0 place-items-center rounded-(--radius-ctx-tile) bg-muted text-xs font-medium text-foreground"
      >
        {tile}
      </span>
      <span className="grid min-w-0 gap-0.5">
        <span className="truncate text-base font-medium text-foreground">{title}</span>
        {description ? <span className="truncate">{description}</span> : null}
      </span>
    </div>
  );
}
