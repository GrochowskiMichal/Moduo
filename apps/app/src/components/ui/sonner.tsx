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
import { useBottomBarPresent, useBottomBarSurfaceOpen } from "@/lib/bottom-bar-presence";
import { useToastPlacement } from "@/lib/toast-placement";

/**
 * Two toasts at most, as frame 4 draws them (call 11 b). A third pushes the
 * oldest out of sight; its clock keeps running, so it can end unseen (sonner
 * never pauses a hidden toast). The newest, for what you just did, always shows.
 */
export const TOASTS_VISIBLE = 2;
/** Frame 4's 6 px between stacked toasts (call 12 b). Sonner takes px and does its stacking maths with it. */
export const TOAST_GAP_PX = 6;

/** Just above the bar's centre; without the bar, the window's 16 px edge inset (call 13 b). */
export const TOAST_OFFSET_ABOVE_BAR = "calc(var(--bar-h) + var(--panel-gap))";
export const TOAST_OFFSET_NO_BAR = "calc(var(--panel-gap) * 2)";

const Toaster = ({ ...props }: ToasterProps) => {
  const { effective } = useAppearance();
  const barShown = useBottomBarPresent();
  // A bar menu or Live card opens into this spot: under it while it's open (call 14).
  const underBarSurface = useBottomBarSurfaceOpen();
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
      offset={{ bottom: barShown ? TOAST_OFFSET_ABOVE_BAR : TOAST_OFFSET_NO_BAR }}
      expand
      // A page may ask for fewer at once (Mail v4: one, §11 B5).
      visibleToasts={placement?.visible ?? TOASTS_VISIBLE}
      gap={TOAST_GAP_PX}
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
          zIndex: underBarSurface ? "var(--z-toast-under-bar)" : "var(--z-toast)",
        } as React.CSSProperties
      }
      {...props}
    />
  );
};

export { Toaster };
