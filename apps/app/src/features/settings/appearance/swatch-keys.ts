import type { KeyboardEvent } from "react";

const NEXT = new Set(["ArrowRight", "ArrowDown"]);
const PREV = new Set(["ArrowLeft", "ArrowUp"]);

/**
 * The radio-group keyboard pattern for a row of swatch buttons (WAI-ARIA
 * radio group): one tab stop (the checked swatch, `tabIndex` from
 * `swatchTabIndex`), arrows move to the next or previous swatch, wrap, and pick
 * it, Home and End jump to the ends.
 */
export function onSwatchKeyDown<T extends string>(
  event: KeyboardEvent<HTMLElement>,
  options: ReadonlyArray<T>,
  current: T,
  pick: (value: T) => void,
): void {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const at = options.indexOf(current);
  let next: number;
  if (NEXT.has(event.key)) next = (at + 1) % options.length;
  else if (PREV.has(event.key)) next = (at - 1 + options.length) % options.length;
  else if (event.key === "Home") next = 0;
  else if (event.key === "End") next = options.length - 1;
  else return;
  event.preventDefault();
  const value = options[next] as T;
  pick(value);
  const radios = event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]');
  radios[next]?.focus();
}

export const swatchTabIndex = (checked: boolean) => (checked ? 0 : -1);
