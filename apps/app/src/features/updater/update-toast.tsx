// The desktop update toasts. A native update (REL-4, AC9): "Moduo 1.2.0 is ready", the
// release's two highlights under the title, then Update & restart and See what's new. A
// downloaded UI bundle (SF-5): "Moduo 1.4.0 is ready" with Reload and See what's new.

import type { ReactNode } from "react";
import { toast } from "sonner";

import { openWhatsNew } from "../whats-new/whats-new-store";
import { manifestHighlights, releaseFromManifest } from "./manifest-notes";

export const UPDATE_TOAST_ID = "moduo-update";
export const BUNDLE_TOAST_ID = "moduo-bundle";

export type UpdateNotes = { version: string; body: string | null; date: string | null };

export function UpdateHighlights({ highlights }: { highlights: string[] }) {
  if (!highlights.length) return null;
  return (
    <ul className="mt-0.5 flex list-disc flex-col gap-0.5 pl-4 text-xs text-muted-foreground">
      {highlights.map((text) => (
        <li key={text}>{text}</li>
      ))}
    </ul>
  );
}

/** "Moduo {version} is ready", until acted on: `action` first, See what's new second. */
function showReadyToast(
  version: string,
  opts: {
    id: string;
    description?: ReactNode;
    action: { label: string; onClick: () => void };
    whatsNew: () => void;
  },
): void {
  toast(`Moduo ${version} is ready`, {
    id: opts.id,
    duration: Number.POSITIVE_INFINITY,
    description: opts.description,
    action: { label: opts.action.label, onClick: () => opts.action.onClick() },
    cancel: { label: "See what's new", onClick: () => opts.whatsNew() },
    // The buttons go on their own row under the text: beside it, the highlights were
    // squeezed into a one-word column.
    classNames: { toast: "flex-wrap", content: "basis-full", cancelButton: "ml-auto" },
  });
}

/** Shows the toast; it stays until acted on. */
export function showUpdateToast(update: UpdateNotes, onUpdate: () => void): void {
  const highlights = manifestHighlights(update.body);
  const upcoming = releaseFromManifest(update);
  showReadyToast(update.version, {
    id: UPDATE_TOAST_ID,
    description: highlights.length ? <UpdateHighlights highlights={highlights} /> : undefined,
    action: { label: "Update & restart", onClick: onUpdate },
    whatsNew: () => (upcoming ? openWhatsNew({ upcoming }) : openWhatsNew()),
  });
}

/** A downloaded UI bundle is ready (copy provisional: Maciej ratifies). Stays until acted on. */
export function showBundleReadyToast(version: string, onReload: () => void): void {
  showReadyToast(version, {
    id: BUNDLE_TOAST_ID,
    action: { label: "Reload", onClick: onReload },
    whatsNew: () => openWhatsNew(),
  });
}
