// The keymap in use (SN-2): the keyboard preset (MV4-12b) is one layer of it, under the
// person's own keys (lib/keymap/layers.ts). Kept as the hotkey layer's door to it, so
// `useAppHotkeys`, `liveDef` and Mail's hints read the effective keys unchanged.

export { type KeyMap } from "../keymap/effective";
export {
  activeKeyMap,
  applyKeyPreset,
  setPresetLayer as setKeyMap,
  useKeyMap,
} from "../keymap/layers";
