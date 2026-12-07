// A first-visit clip (AO-10): frames recorded from the real app, shown in turn
// with a cross-fade, still under reduced motion. It fills the modal's media box
// (AuthCardMedia, 6 px inside the card). A clip that can't load leaves the box
// empty; the words carry the highlight.

import { useEffect, useState } from "react";

import { cn } from "../../lib/utils";

/** How long each frame stays before the next fades in. */
const FRAME_MS = 1800;

/** Reduced motion, the app's override layered over the OS's (tokens.css). */
function wantsStillClips(): boolean {
  if (typeof document === "undefined" || typeof window === "undefined") return true;
  const override = document.documentElement.getAttribute("data-motion");
  if (override === "reduced") return true;
  if (override === "full") return false;
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

export function FirstVisitClip({ frames }: { frames: readonly string[] }) {
  const [shown, setShown] = useState(0);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    setShown(0);
    if (frames.length < 2 || wantsStillClips()) return;
    const timer = window.setInterval(() => setShown((n) => (n + 1) % frames.length), FRAME_MS);
    return () => window.clearInterval(timer);
  }, [frames]);
  if (broken) return null;
  return (
    <div aria-hidden data-slot="first-visit-clip" className="absolute inset-0">
      {frames.map((src, n) => (
        <img
          key={src}
          src={src}
          alt=""
          draggable={false}
          onError={() => setBroken(true)}
          className={cn(
            "absolute inset-0 size-full object-cover object-top transition-opacity duration-(--motion-slow) ease-(--ease-out)",
            n === shown ? "opacity-100" : "opacity-0",
          )}
        />
      ))}
    </div>
  );
}
