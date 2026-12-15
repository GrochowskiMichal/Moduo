// What a key on the bar's line does (SN-3): pure, so the bar only applies the answer.
// Verbs and numbers come from the key table (keys.ts); the rest are the grammar's own:
// a tab's name then Tab, Backspace on an empty line, ↑/↓ through earlier searches.

import { stepHistory } from "./find/history";
import type { TaskLens } from "./find/lens";
import { barKeyAction, type BarKeyContext, type BarKeyEvent } from "./keys";
import {
  type BarModuleId,
  type BarTab,
  type BarVerb,
  NEW_TYPES,
  tabForNumber,
  tabNamed,
} from "./scope";

export type LineState = {
  verb: BarVerb;
  scope: BarModuleId;
  query: string;
  /** Where ↑ has got to in the history (-1: your own line). */
  histAt: number;
  /** New is on the tab's second type (its number pressed again, 23 a). */
  second?: boolean;
};

/** "close", a change to the bar's state, or null (the key isn't the bar's). */
export type LineStep =
  | "close"
  | {
      verb?: BarVerb;
      scope?: BarModuleId;
      query?: string;
      histAt?: number;
      lens?: TaskLens;
      second?: boolean;
    }
  | null;

type Env = { ctx: BarKeyContext; tabs: readonly BarTab[]; history: readonly string[] };

/** The bar's verbs and numbers, wherever focus is inside it. */
export function barKeyStep(e: BarKeyEvent, s: LineState, env: Pick<Env, "ctx" | "tabs">): LineStep {
  const action = barKeyAction(e, env.ctx);
  if (action?.type === "verb") return action.verb === s.verb ? "close" : { verb: action.verb };
  if (action?.type !== "number") return null;
  const tab = tabForNumber(env.tabs, action.n);
  if (!tab) return {};
  // In New the same number again picks the module's second type, and again its main (23 a).
  if (s.verb === "new" && tab.id === s.scope && NEW_TYPES[tab.id].second) {
    return { second: !s.second };
  }
  return scopeTo(s, tab.id);
}

function scopeTo(s: LineState, scope: BarModuleId): LineStep {
  return s.scope === scope ? {} : { scope, lens: {}, second: false };
}

function scopeKeys(e: BarKeyEvent, s: LineState, env: Env): LineStep {
  const plain = !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey;
  if (e.key === "Tab" && plain) {
    const tab = tabNamed(env.tabs, s.query);
    return tab ? { scope: tab.id, query: "", histAt: -1, lens: {} } : null;
  }
  if (e.key === "Backspace" && s.query === "" && s.scope !== "home") return scopeTo(s, "home");
  return null;
}

function historyKeys(e: BarKeyEvent, s: LineState, env: Env): LineStep {
  if (s.verb !== "find") return null;
  const recalled = s.histAt >= 0 && s.query === env.history[s.histAt];
  const up = e.key === "ArrowUp" && (s.query === "" || recalled);
  const down = e.key === "ArrowDown" && recalled;
  if (!up && !down) return null;
  const step = stepHistory(env.history, s.histAt, up ? 1 : -1);
  return step ? { query: step.text, histAt: step.at } : null;
}

/** The bar's answer to a key on its line; anything but null is the bar's (prevent it). */
export function lineKeyStep(e: BarKeyEvent, s: LineState, env: Env): LineStep {
  return barKeyStep(e, s, env) ?? scopeKeys(e, s, env) ?? historyKeys(e, s, env);
}
