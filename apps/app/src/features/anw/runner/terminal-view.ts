/**
 * The terminal the Watch panel draws into (ANW-17): xterm.js in the app
 * (`xterm-terminal.ts`, its own lazy chunk), a fake in tests (jsdom can't
 * draw xterm).
 */
export type TerminalView = {
  write(data: string | Uint8Array): void;
  /** Clears the screen and the scrollback. */
  clear(): void;
  size(): { cols: number; rows: number };
  /** Fits the columns and rows to the panel. */
  fit(): void;
  focus(): void;
  /** Keys typed; returns the stop. */
  onInput(cb: (data: string) => void): () => void;
  dispose(): void;
};

export type CreateTerminal = (host: HTMLElement) => Promise<TerminalView>;
