import { XIcon } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import type * as React from "react";

import { cn } from "@/lib/utils";

function Dialog({ ...props }: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogTrigger({ ...props }: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({ ...props }: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({ ...props }: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

function DialogOverlay({
  className,
  style,
  still = false,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay> & {
  /** No fade: the scrim is there at once and gone at once. */
  still?: boolean;
}) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 bg-(--scrim)",
        !still && "data-[state=closed]:animate-out data-[state=closed]:fade-out-0",
        !still && "data-[state=open]:animate-in data-[state=open]:fade-in-0",
        className,
      )}
      style={{ zIndex: "var(--z-overlay)", ...style }}
      {...props}
    />
  );
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  overlayClassName,
  style,
  onInteractOutside,
  placement = "center",
  still = false,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean;
  /** Tunes the scrim behind this dialog (e.g. a heavier one for Settings). */
  overlayClassName?: string;
  /** "top": pinned --bar-top down, appearing at once and fading out (the one
   *  bar, SN-3); "center" grows in from the middle. */
  placement?: "center" | "top";
  /** No motion at all, in or out (Home's expanded view, H62 b). */
  still?: boolean;
}) {
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay className={overlayClassName} still={still} />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          placement === "top"
            ? "motion-exit fixed top-(--bar-top) left-1/2 grid w-full max-w-lg -translate-x-1/2 gap-4 p-6 outline-none"
            : "fixed top-1/2 left-1/2 grid w-full max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 p-6 outline-none",
          placement === "center" && !still && "motion-pop",
          "rounded-xl border border-border bg-card text-card-foreground",
          className,
        )}
        style={{
          zIndex: "var(--z-dialog)",
          boxShadow: "var(--shadow-overlay)",
          ...style,
        }}
        onInteractOutside={(e) => {
          onInteractOutside?.(e);
          // A toast (an Undo raised from inside the dialog) can be pressed
          // without closing the dialog under it.
          if (e.target instanceof Element && e.target.closest("[data-sonner-toaster]")) {
            e.preventDefault();
          }
        }}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            className={cn(
              "absolute top-4 right-4 inline-flex items-center justify-center rounded-md text-muted-foreground",
              "transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-hover hover:text-foreground",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              "disabled:pointer-events-none",
              "size-7 [&_svg]:size-4",
            )}
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2 text-left", className)}
      {...props}
    />
  );
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)}
      {...props}
    />
  );
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("font-display text-lg leading-snug text-foreground", className)}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
