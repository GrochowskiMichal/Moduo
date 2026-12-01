// "Run on this computer" (ANW-16) is this computer's choice, per D.I.: kept
// on the device (another computer of the same person decides for itself),
// with the optional path to Claude Code when it isn't found on its own.

import { useSyncExternalStore } from "react";

const EVENT = "moduo:anw-runner";
const onKey = (diId: string) => `moduo:anw-runner:${diId}`;
const PATH_KEY = "moduo:anw-runner:claude-path";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

let version = 0;
const bump = () => {
  version += 1;
};

function writeKey(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage unavailable: the choice lasts until the window reloads.
  }
  bump();
  window.dispatchEvent(new Event(EVENT));
}

export function runnerOn(diId: string): boolean {
  return read(onKey(diId)) === "on";
}

export function setRunnerOn(diId: string, on: boolean): void {
  writeKey(onKey(diId), on ? "on" : null);
}

/** The path the person set for Claude Code; null to look for it. */
export function claudePath(): string | null {
  return read(PATH_KEY)?.trim() || null;
}

export function setClaudePath(path: string | null): void {
  writeKey(PATH_KEY, path?.trim() || null);
}

function subscribe(onChange: () => void): () => void {
  const fromOtherWindow = () => {
    bump();
    onChange();
  };
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", fromOtherWindow);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", fromOtherWindow);
  };
}

/** Whether this computer runs the D.I. (false for none). */
export function useRunnerOn(diId: string | null): boolean {
  return useSyncExternalStore(
    subscribe,
    () => (diId ? runnerOn(diId) : false),
    () => false,
  );
}

/** The Claude Code path setting, live. */
export function useClaudePath(): string | null {
  return useSyncExternalStore(subscribe, claudePath, () => null);
}

/** Changes whenever any runner setting does (to re-read which D.I.s run here). */
export function useRunnerSettingsVersion(): number {
  return useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );
}
