// Esc's last rung in a conversation (chat final, call 16): once nothing nearer
// takes it (a menu, the edit or reply quote, a selection, a panel item, Catch
// up), Esc marks the conversation read and goes to its newest message.

/** Surfaces that close on Esc themselves: an Esc that started inside one is theirs. */
const OWNS_ESCAPE =
  '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"], [data-radix-popper-content-wrapper]';

/**
 * Whether an Esc is still free for "mark read": nothing nearer claimed it
 * (`defaultPrevented`) and it didn't start inside a menu, dialog or picker
 * (those close on Esc without claiming the event, and may be gone by now).
 */
export function escapeIsFree(event: Pick<KeyboardEvent, "defaultPrevented" | "target">): boolean {
  if (event.defaultPrevented) return false;
  const target = event.target;
  if (!(target instanceof Element)) return true;
  return !target.closest(OWNS_ESCAPE);
}

/**
 * ⌥-click on a message (call 16): mark unread from there. A click on a link,
 * chip or button inside keeps its own meaning, as ⌘-click does.
 */
export function isMarkUnreadClick(
  e: Pick<MouseEvent, "altKey" | "metaKey" | "ctrlKey" | "shiftKey" | "target">,
): boolean {
  if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return false;
  const el = e.target instanceof Element ? e.target : null;
  return !el?.closest('a, button, [role="button"], [contenteditable="true"]');
}
