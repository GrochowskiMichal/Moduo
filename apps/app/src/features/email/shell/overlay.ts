// A dialog, menu or sheet open over Mail's list takes the keys (Mail v4 final pass, L1):
// with the keys sheet, Display, a tab's menu, ⋯, an account's menu, the folder-delete
// alert, the agents' Review sheet or Move open, `e` or `#` never acts on the list behind.
// Only open Radix overlays count (`data-state="open"`): Mail's own floating draft window
// and the composer's link field are plain `role="dialog"` and leave the keys alone.

const OPEN_OVERLAY =
  '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]';

/** An open overlay that isn't the one holding Mail's list. */
export function overlayOpen(doc: Document = document): boolean {
  const open = doc.querySelectorAll<HTMLElement>(OPEN_OVERLAY);
  if (open.length === 0) return false;
  const list = doc.querySelector('[data-mail-pane="list"]');
  return Array.from(open).some((el) => !list || !el.contains(list));
}
