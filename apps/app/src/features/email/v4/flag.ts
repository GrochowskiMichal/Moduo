// Mail v4 behind an opt-in flag (specs/mail-v4.md, MV4-1): `moduo:mail:v4` = "1"
// in this device's storage turns it on; `/email?mailv4=1` sets it and
// `?mailv4=0` clears it. Off by default, so today's Mail is what everyone sees.
// Read once per mount, like `moduo:mail:engine` (engine/behavior.ts).

import { useEffect, useState } from "react";

export const MAIL_V4_KEY = "moduo:mail:v4";

/** `?mailv4=` as the router hands it over (it parses `1` as a number). */
export type MailV4Param = "1" | "0";

/** The URL's `mailv4` value, normalised; anything else is no instruction. */
export function parseMailV4Param(value: unknown): MailV4Param | undefined {
  if (value === 1 || value === "1" || value === true || value === "true") return "1";
  if (value === 0 || value === "0" || value === false || value === "false") return "0";
  return undefined;
}

/** Whether Mail v4 is on for this device. */
export function readMailV4(): boolean {
  try {
    return window.localStorage.getItem(MAIL_V4_KEY) === "1";
  } catch {
    return false;
  }
}

/** Sets ("1") or clears ("0") the flag; no param leaves it as it is. */
export function applyMailV4Param(param: MailV4Param | undefined): void {
  if (param === undefined) return;
  try {
    if (param === "1") window.localStorage.setItem(MAIL_V4_KEY, "1");
    else window.localStorage.removeItem(MAIL_V4_KEY);
  } catch {
    /* storage disabled: the flag stays as it was */
  }
  // After the render that applied it (Mail applies its param while rendering).
  setTimeout(() => dispatchEvent(new Event(MAIL_V4_KEY)));
}

/** `useSyncExternalStore`'s subscribe: a `?mailv4=` param changed the flag. */
export const onMailV4 = (f: () => void) => (
  addEventListener(MAIL_V4_KEY, f),
  () => removeEventListener(MAIL_V4_KEY, f)
);

/**
 * The flag for one mount of Mail: a `?mailv4=` param is applied first, then the
 * stored value is read once. A param that arrives while mounted applies too.
 */
export function useMailV4(param?: MailV4Param): boolean {
  const [on, setOn] = useState(() => {
    applyMailV4Param(param);
    return readMailV4();
  });
  useEffect(() => {
    if (param === undefined) return;
    applyMailV4Param(param);
    setOn(readMailV4());
  }, [param]);
  return on;
}
