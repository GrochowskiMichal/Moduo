// xterm.js for the Watch panel (ANW-17): its own lazy chunk, loaded only when a
// panel opens (the first-load budget, build-tooling.md). Colours and font come
// from the panel's own computed style, so the terminal follows the tokens.

import "@xterm/xterm/css/xterm.css";

import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";

import type { TerminalView } from "./terminal-view";

export function createXterm(host: HTMLElement): TerminalView {
  const style = getComputedStyle(host);
  const term = new Terminal({
    cursorBlink: true,
    scrollback: 10_000,
    fontFamily: style.fontFamily,
    fontSize: Number.parseFloat(style.fontSize) || undefined,
    theme: {
      background: style.backgroundColor,
      foreground: style.color,
      cursor: style.color,
    },
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open(host);
  fit.fit();
  return {
    write: (data) => term.write(data),
    clear: () => term.reset(),
    size: () => ({ cols: term.cols, rows: term.rows }),
    fit: () => fit.fit(),
    focus: () => term.focus(),
    onInput: (cb) => {
      const sub = term.onData(cb);
      return () => sub.dispose();
    },
    dispose: () => term.dispose(),
  };
}

export default createXterm;
