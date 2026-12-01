// Mail v4 behind the app's per-person feature flag `mail-v4` (SF-7, lib/flags.ts;
// specs/mail-v4.md decision 2): on for whoever PostHog's flag targets. Outside
// production a device switch also turns it on for review: `moduo:mail:v4` = "1" in
// this device's storage, set by `/email?mailv4=1` and cleared by `?mailv4=0`.
// Production ignores the switch and the param. Off by default, so today's Mail is
// what everyone sees. Read once per mount, like `moduo:mail:engine`.

import { useEffect, useState } from "react";

import { flagOn, subscribeFlags } from "@/lib/flags";

import { resolveAppEnvironment } from "../../settings/about";

export const MAIL_V4_KEY = "moduo:mail:v4";

/** `?mailv4=` as the router hands it over (it parses `1` as a number). */
export type MailV4Param = "1" | "0";

/** The URL's `mailv4` value, normalised; anything else is no instruction. */
export function parseMailV4Param(value: unknown): MailV4Param | undefined {
  if (value === 1 || value === "1" || value === true || value === "true") return "1";
  if (value === 0 || value === "0" || value === false || value === "false") return "0";
  return undefined;
}

/** The device switch and `?mailv4=` count only outside production. */
export const deviceSwitchAllowed = (environment = resolveAppEnvironment()) =>
  environment !== "production";

/** Whether Mail v4 is on: the person's flag, or (outside production) this device's switch. */
export function readMailV4(): boolean {
  if (flagOn("mail-v4")) return true;
  if (!deviceSwitchAllowed()) return false;
  try {
    return window.localStorage.getItem(MAIL_V4_KEY) === "1";
  } catch {
    return false;
  }
}

/** Sets ("1") or clears ("0") the flag; no param leaves it as it is. */
export function applyMailV4Param(param: MailV4Param | undefined): void {
  if (param === undefined || !deviceSwitchAllowed()) return;
  try {
    if (param === "1") window.localStorage.setItem(MAIL_V4_KEY, "1");
    else window.localStorage.removeItem(MAIL_V4_KEY);
  } catch {
    /* storage disabled: the flag stays as it was */
  }
  // After the render that applied it (Mail applies its param while rendering).
  setTimeout(() => dispatchEvent(new Event(MAIL_V4_KEY)));
}

/** `useSyncExternalStore`'s subscribe: the person's flag or a `?mailv4=` param changed. */
export const onMailV4 = (f: () => void) => {
  addEventListener(MAIL_V4_KEY, f);
  const stop = subscribeFlags(f);
  return () => {
    removeEventListener(MAIL_V4_KEY, f);
    stop();
  };
};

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
