// HW-4 — what Home's keys look for in a body (H37 b: "one key checks off").
// Space on a focused tile presses its one-step control; Space on a focused row
// presses the row's own control (a `TileRowControl`: the check, Join, Got it).

/** Spread on a tile's one-step control (Start, Join the meeting on now): `<Button {...ONE_STEP}>`. */
export const ONE_STEP = { "data-one-step": "" } as const;

/** The first enabled one-step control in a tile. */
/** Clicks Home's keys made (Enter, ⌘↵ on a tile): no press to measure a drag from. */
export const KEY_CLICKS = new WeakSet<Event>();

export const ONE_STEP_SELECTOR = "[data-one-step]:not([disabled])";

/** The first enabled control in a row's `TileRowControl`. */
export const ROW_CONTROL_SELECTOR =
  "[data-row-control] :is(button, a[href], [role='checkbox'], [role='switch']):not([disabled])";
