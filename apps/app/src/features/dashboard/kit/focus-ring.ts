// HW-2 — Home's keyboard focus ring (drawn in group 1, Inbox's leftovers): the
// app's ring, 2 px in the accent with no gap, on tiles, rows and controls.
// Mouse clicks don't show it (focus-visible). HW-4 moves focus; this is the look.

/** A tile: the ring sits outside the card, so the card's clipping can't hide it. */
export const TILE_FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** A row or a control inside a tile (rows are inset by the tile's padding, so the ring shows). */
export const ROW_FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring";
