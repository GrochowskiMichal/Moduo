import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react";
import type * as React from "react";
import { Toaster as Sonner, type ToasterProps } from "sonner";

import { useAppearance } from "@/lib/appearance";
import { useToastPlacement } from "@/lib/toast-placement";

const Toaster = ({ ...props }: ToasterProps) => {
  const { effective } = useAppearance();
  // A page may narrow toasts while it shows (Mail v4: one at a time).
  const placement = useToastPlacement();

  return (
    <Sonner
      theme={effective.theme}
      // A modal dialog sets `pointer-events: none` on the body; toasts (an
      // Undo raised from inside a dialog) must stay pressable above it.
      className="toaster group pointer-events-auto"
      // DI19 a: just above the bottom bar's centre, floating over the content.
      // Toasts are a moment; anything that lasts is a Live capsule in the bar.
      // `expand` keeps two readable, stacked upward with the newest nearest the bar.
      position="bottom-center"
      offset={{ bottom: "calc(var(--bar-h) + var(--panel-gap))" }}
      expand
      {...(placement?.visible ? { visibleToasts: placement.visible } : {})}
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--success-bg": "var(--popover)",
          "--success-text": "var(--success)",
          "--success-border": "var(--border)",
          "--error-bg": "var(--popover)",
          "--error-text": "var(--destructive)",
          "--error-border": "var(--border)",
          "--warning-bg": "var(--popover)",
          "--warning-text": "var(--warning)",
          "--warning-border": "var(--border)",
          "--info-bg": "var(--popover)",
          "--info-text": "var(--info)",
          "--info-border": "var(--border)",
          "--border-radius": "var(--radius-md)",
          "--font-family": "var(--font-body)",
          zIndex: "var(--z-toast)",
        } as React.CSSProperties
      }
      {...props}
    />
  );
};

export { Toaster };
