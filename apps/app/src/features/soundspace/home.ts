// HW-44 — the shaper for W12 Soundspace on Home (studio-group4.js `soundW`):
// the mix's name and what it's doing, one row per sound with its level, and
// the ready-made mixes. Pure, so the tile, the expanded view and the stories
// draw the same rows.

import { binauralBeat, MIXES, pointSound, type PointSoundId } from "./catalog";
import type { Scene } from "./model";

/** A sound's row: a placed sound, or the binaural beat. */
export interface SoundRow {
  key: PointSoundId | "binaural";
  name: string;
  /** Its level, 0 to 100. */
  level: number;
  /** Switched on in the mix (a switched-off sound stays in the list). */
  on: boolean;
}

/** The sounds in the mix as rows: the placed sounds in order, then the binaural beat. */
export function soundRows(scene: Scene): SoundRow[] {
  const rows: SoundRow[] = scene.voices.map((voice) => ({
    key: voice.id,
    name: pointSound(voice.id).name,
    level: Math.round(voice.volume * 100),
    on: voice.on,
  }));
  if (scene.binaural) {
    rows.push({
      key: "binaural",
      name: binauralBeat(scene.binaural.id).name,
      level: Math.round(scene.binaural.volume * 100),
      on: scene.binaural.on,
    });
  }
  return rows;
}

/** The mix's name: a ready-made mix's, else "My space" (the module's own words). */
export function mixLabel(scene: Scene): string {
  return scene.mixName ?? "My space";
}

/** From this inner width the status line says when the sleep timer stops it. */
export const STATUS_WIDE = 260;

/**
 * The line under the mix's name: "View only" for a reader, else "Playing, stops
 * at 12:10" (the sleep timer, from 260 px wide), "Playing" or "Paused".
 */
export function soundStatus(opts: {
  playing: boolean;
  canWrite: boolean;
  sleepEndsAt: number | null;
  width: number;
  /** The app's clock time for a moment ("12:10", "12:10 PM"). */
  clock: (ms: number) => string;
}): string {
  if (!opts.canWrite) return "View only";
  if (!opts.playing) return "Paused";
  if (opts.sleepEndsAt !== null && opts.width >= STATUS_WIDE) {
    return `Playing, stops at ${opts.clock(opts.sleepEndsAt)}`;
  }
  return "Playing";
}

/** The ready-made mixes, the one loaded marked. */
export function mixChoices(scene: Scene): { id: string; name: string; on: boolean }[] {
  return MIXES.map((mix) => ({ id: mix.id, name: mix.name, on: mix.name === scene.mixName }));
}

/** The sleep timer's choices, in minutes (0 is Off), and their words. */
export function sleepLabel(minutes: number): string {
  return minutes === 0 ? "Off" : `${minutes} min`;
}
