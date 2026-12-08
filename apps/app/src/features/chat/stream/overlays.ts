// What floats over one row of the stream: the ⋯ menu, the toolbar's emoji
// picker, and the "Add reaction" picker at the end of a reactions row (chat
// fixes D, batch A's leftover). The stream knows all three, so the row they
// belong to stays drawn and selected while one is open, its toolbar stays,
// and the feed's blur keeps the selection; a row that leaves the stream
// (deleted, moved) takes them along. Split out of `message-stream.tsx`.

import { useEffect, useState } from "react";

import type { StreamRow } from "./estimate";

export type StreamOverlays = {
  menu: { key: string; reactions: boolean } | null;
  setMenu: (menu: { key: string; reactions: boolean } | null) => void;
  /** The toolbar's full emoji picker (CH29b "any emoji"), by row. */
  picker: string | null;
  setPicker: (key: string | null) => void;
  /** The reactions row's "Add reaction" picker, by row. */
  chip: string | null;
  setChip: (key: string | null) => void;
  /** The row something floats over (null: none). */
  overlayKey: string | null;
};

export function useStreamOverlays(rows: readonly StreamRow[]): StreamOverlays {
  const [menu, setMenu] = useState<StreamOverlays["menu"]>(null);
  const [picker, setPicker] = useState<string | null>(null);
  const [chip, setChip] = useState<string | null>(null);
  useEffect(() => {
    const gone = (key: string | null) =>
      !!key && !rows.some((r) => r.key === key && r.type === "message");
    if (gone(menu?.key ?? null)) setMenu(null);
    if (gone(picker)) setPicker(null);
    if (gone(chip)) setChip(null);
  }, [rows, menu, picker, chip]);
  return {
    menu,
    setMenu,
    picker,
    setPicker,
    chip,
    setChip,
    overlayKey: menu?.key ?? picker ?? chip,
  };
}
