// Whether Mail runs on this computer (MR-16): the rebuilt engine on the desktop, or the
// fixture engine anywhere it's switched on; the web shows linked conversations only
// (Mail v4 §15, 59 b). Light on purpose: the bar's New → Email reads it (SN-10) without
// loading Mail's page.

import { useMailStore } from "../store/use-mail-store";
import { mailEngineMode, mailFixtureScenario } from "./behavior";

const IS_DESKTOP = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Mail runs on the rebuilt engine (MR-16) on desktop, or on the fixture
 *  engine anywhere it's switched on; the web shows its tissue view. */
export function useMailOnEngine(): boolean {
  const hasEngine = useMailStore((s) => s.engine !== null);
  const mode = mailEngineMode();
  return hasEngine || mode === "fixture" || (IS_DESKTOP && mode === "on");
}

/** Mail can write an email here: it runs on an engine, and not the lab's web world. */
export function useMailComposesHere(): boolean {
  const onEngine = useMailOnEngine();
  const webLab = mailEngineMode() === "fixture" && mailFixtureScenario().includes("web");
  return onEngine && !webLab;
}
