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
  const { appearance } = useAppearance();
  // A page may move toasts while it shows (Mail v4: above the bar's centre, one at a time).
  const placement = useToastPlacement();

  return (
    <Sonner
      theme={appearance.theme}
      // A modal dialog sets `pointer-events: none` on the body; toasts (an
      // Undo raised from inside a dialog) must stay pressable above it.
      className="toaster group pointer-events-auto"
      position={placement?.position ?? "bottom-right"}
      {...(placement?.bottom ? { offset: { bottom: placement.bottom } } : {})}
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
