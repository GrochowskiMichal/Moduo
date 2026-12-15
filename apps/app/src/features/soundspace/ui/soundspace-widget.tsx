// HW-44 — W12 Soundspace on Home (specs/home-widgets.md AC1–AC5,
// studio-group4.js `soundW`): play or pause and the mix at the top, then one
// row per sound with its level, on the dashboard kit. The drawing is
// soundspace-parts.tsx; the whole mixer (mixes, sleep timer, every sound, the
// stage that places them) is the expanded view, soundspace-expanded.tsx.
//
// The scene is saved in the widget's own config (`use-soundspace-scene.ts`).
// Playback is app-wide (`../store.ts`), so it keeps playing when you leave
// Home and the top-bar chip can pause it. Soundspace reads its own store, not
// a dashboard source: the store is the playback itself, and the scene lives in
// the widget's config (the one module store Home reads, as the Focus timer
// reads Focus's; ui/expanded-view.tsx).

import { useMemo } from "react";

import { formatTime } from "@/lib/time-format";

import { useTileLayout } from "../../dashboard/kit/tile-box";
import type { WidgetComponentProps } from "../../dashboard/registry/types";
import { mixChoices, mixLabel, soundRows, soundStatus } from "../home";
import { isFull, type Scene } from "../model";
import { useSoundspacePlayback } from "../store";
import { AddSound } from "./add-sound";
import { SoundspaceView, type SoundspaceViewActions } from "./soundspace-parts";
import { type SoundspaceActions, useSoundspaceScene } from "./use-soundspace-scene";

/** The kit's actions on a scene: a level goes to its sound, or to the binaural beat. */
export function viewActions(scene: Scene, actions: SoundspaceActions): SoundspaceViewActions {
  return {
    togglePlay: actions.togglePlay,
    setLevel: (key, level) => {
      if (key === "binaural") actions.patchBinaural({ volume: level / 100 });
      else actions.patchVoice(key, { volume: level / 100 });
    },
    loadMix: actions.loadMix,
    renderAdd: (trigger) => (
      <AddSound scene={scene} actions={actions}>
        {trigger}
      </AddSound>
    ),
  };
}

export function SoundspaceWidget({ widget, canWrite, updateConfig }: WidgetComponentProps) {
  const { scene, playing, actions } = useSoundspaceScene({ widget, canWrite, updateConfig });
  const { sleepEndsAt } = useSoundspacePlayback();
  const { inner } = useTileLayout();
  const rows = useMemo(() => soundRows(scene), [scene]);
  const status = soundStatus({
    playing,
    canWrite,
    // The timer is the space's; it reads only while this tile's space plays.
    sleepEndsAt: playing ? sleepEndsAt : null,
    width: inner.width,
    clock: formatTime,
  });
  return (
    <SoundspaceView
      name={mixLabel(scene)}
      status={status}
      playing={playing}
      canWrite={canWrite}
      rows={rows}
      mixes={mixChoices(scene)}
      canAdd={!isFull(scene)}
      actions={viewActions(scene, actions)}
    />
  );
}
