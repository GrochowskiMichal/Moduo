// Tests: pins the computer the keys are written for. jsdom's `navigator.platform` is
// empty, which reads as "not a Mac"; a test that checks the drawn Mac keys (⇧S) pins
// "MacIntel", and Windows' words (Shift+S, Ctrl+Z) pin "Win32" (MV4-13, AC67).

/** Sets `navigator.platform` until the returned function puts it back. */
export function pinPlatform(platform: "MacIntel" | "Win32"): () => void {
  Object.defineProperty(navigator, "platform", { configurable: true, get: () => platform });
  return () => {
    delete (navigator as { platform?: string }).platform;
  };
}
