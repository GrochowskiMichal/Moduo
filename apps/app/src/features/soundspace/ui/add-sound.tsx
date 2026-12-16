// "Add a sound": the picker in a popover over whatever opened it. The picker's
// code (the sound library) loads the first time it opens, so the tile's chunk
// stays small (HW-44).

import { lazy, type ReactElement, Suspense, useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import type { Scene } from "../model";
import type { SoundspaceActions } from "./use-soundspace-scene";

const SoundLibrary = lazy(() =>
  import("./sound-library").then((m) => ({ default: m.SoundLibrary })),
);

export function AddSound({
  scene,
  actions,
  children,
}: {
  scene: Scene;
  actions: Pick<SoundspaceActions, "addPoint" | "setBinaural">;
  /** The button that opens it. */
  children: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={12}
        className="flex w-90 p-0"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {open ? (
          <Suspense fallback={null}>
            <SoundLibrary
              scene={scene}
              onAddPoint={(id) => {
                // A sound already in the space opens its card instead.
                if (!actions.addPoint(id)) setOpen(false);
              }}
              onSetBinaural={actions.setBinaural}
            />
          </Suspense>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
