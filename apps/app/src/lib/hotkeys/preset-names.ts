// The keyboard presets' names (MV4-12b), apart from their keys (./presets.ts, a chunk of
// its own): the ? sheet's "Preset: Moduo" line reads these without loading the maps.

export const KEY_PRESETS = [
  { id: "moduo", name: "Moduo" },
  { id: "superhuman", name: "Superhuman / Gmail" },
  { id: "spark", name: "Spark" },
  { id: "apple", name: "Apple Mail" },
] as const;

export type KeyPresetId = (typeof KEY_PRESETS)[number]["id"];

/** A known preset id, else Moduo. */
export function keyPresetId(id: string): KeyPresetId {
  return KEY_PRESETS.some((p) => p.id === id) ? (id as KeyPresetId) : "moduo";
}

export const keyPresetName = (id: string): string =>
  KEY_PRESETS.find((p) => p.id === keyPresetId(id))?.name ?? "Moduo";
