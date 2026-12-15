// HW-5 — Home's other held gestures: the corner resize and a widget held out
// of the gallery. While one is held, `useGridDrag`'s `isGestureLive` answers
// true, so the page keys (←/→, E, the tile keys) and their saves wait, as they
// do under a dragged tile: a page turn or a key's save mid-gesture would land
// the gesture on the wrong page or overwrite the key's change.

let held = 0;

/** Start a held gesture; call the returned function once it ends (extra calls do nothing). */
export function holdGesture(): () => void {
  held += 1;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    held -= 1;
  };
}

/** Whether a corner resize or a gallery hold is under way. */
export function isGestureHeld(): boolean {
  return held > 0;
}
