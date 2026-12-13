// The Watch / Take over panel (ANW-17, AC25, decision 25): a Sheet over the
// thread, never a route, in its own lazy chunk. Watch draws the run's stream
// as text, from its start and then live. Take over calls the op (the run ends
// as taken over), stops the headless run, then opens `claude --resume` in a
// pty here; from then on the person at the keyboard drives the session.
// Closing the panel kills that session.

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useReturnFocus } from "@/hooks/use-return-focus";

import { runStore, useLocalRun } from "./run-store";
import type { WatchPorts } from "./run-watch";
import { streamText } from "./stream-text";
import type { CreateTerminal, TerminalView } from "./terminal-view";

type Mode = "watch" | "taking" | "interactive" | "ended";

const DIM = "\x1b[2m";
const OFF = "\x1b[0m";

/** xterm.js, fetched only when a panel opens. */
const loadXterm: CreateTerminal = (host) =>
  import(/* webpackChunkName: "xterm" */ "./xterm-terminal").then((m) => m.createXterm(host));

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

const DESCRIPTION: Record<Mode, string> = {
  watch: "Watching the session as it runs. Take over to continue it here yourself.",
  taking: "Taking over…",
  interactive: "You're in the session. Closing this panel ends it.",
  ended: "The session has ended.",
};

/** Keeps the panel's clicks, keys and menus out of the message row under it. */
function stop(e: { stopPropagation(): void }) {
  e.stopPropagation();
}

export default function WatchPanel({
  runId,
  ports,
  createTerminal = loadXterm,
  onClose,
}: {
  runId: string;
  ports: WatchPorts;
  createTerminal?: CreateTerminal;
  onClose: () => void;
}) {
  const run = useLocalRun(runId);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [view, setView] = useState<TerminalView | null>(null);
  const [mode, setMode] = useState<Mode>("watch");
  const [error, setError] = useState<string | null>(null);
  const modeRef = useRef<Mode>("watch");
  const written = useRef(0);
  const busy = useRef(false);
  const ptyOpen = useRef(false);
  const unmounted = useRef(false);
  const subs = useRef<(() => void)[]>([]);
  /** Set once taken over, until the thread is released again. */
  const held = useRef<string | null>(null);
  const device = useRef("");
  const returnFocus = useReturnFocus(true);

  const go = (next: Mode) => {
    modeRef.current = next;
    setMode(next);
  };

  // The terminal, once the panel has a place for it.
  useEffect(() => {
    if (!host) return;
    let live = true;
    let made: TerminalView | null = null;
    createTerminal(host).then(
      (v) => {
        if (!live) {
          v.dispose();
          return;
        }
        made = v;
        setView(v);
      },
      (e: unknown) => {
        if (live) setError(errorText(e));
      },
    );
    return () => {
      live = false;
      made?.dispose();
    };
  }, [host, createTerminal]);

  // Watch: every line not yet drawn, from the run's start.
  useEffect(() => {
    if (!view || mode !== "watch") return;
    const cur = runStore.get(runId);
    if (!cur) return;
    if (written.current < cur.base) {
      view.write(`${DIM}… earlier output not kept${OFF}\r\n`);
      written.current = cur.base;
    }
    const end = cur.base + cur.lines.length;
    for (let i = written.current; i < end; i += 1) {
      const text = streamText(cur.lines[i - cur.base] ?? "");
      if (text) view.write(`${text}\r\n`);
    }
    written.current = end;
  }, [view, run, mode, runId]);

  // Keys reach the session only once it's taken over.
  useEffect(() => {
    if (!view) return;
    return view.onInput((data) => {
      if (modeRef.current === "interactive") ports.terminal.write(runId, data).catch(() => {});
    });
  }, [view, ports, runId]);

  // The pty follows the panel's size.
  useEffect(() => {
    if (!host || !view || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      view.fit();
      if (modeRef.current !== "interactive") return;
      const { cols, rows } = view.size();
      ports.terminal.resize(runId, cols, rows).catch(() => {});
    });
    ro.observe(host);
    return () => ro.disconnect();
  }, [host, view, ports, runId]);

  // Closing the panel kills the taken-over session and frees its thread.
  useEffect(() => {
    unmounted.current = false;
    return () => {
      unmounted.current = true;
      for (const s of subs.current) s();
      subs.current = [];
      if (ptyOpen.current) {
        ptyOpen.current = false;
        ports.terminal.close(runId).catch(() => {});
      }
      if (held.current) {
        held.current = null;
        ports.terminalClosed(runId, device.current).catch(() => {});
      }
    };
  }, [ports, runId]);

  function release() {
    for (const s of subs.current) s();
    subs.current = [];
    if (held.current) {
      held.current = null;
      ports.terminalClosed(runId, device.current).catch(() => {});
    }
  }

  async function takeOver() {
    const cur = runStore.get(runId);
    if (busy.current || !view || !cur) return;
    busy.current = true;
    setError(null);
    go("taking");
    device.current = cur.device;
    try {
      // This computer can open the session before the run is given up.
      await ports.preflight(cur.diId, cur.claudePath);
      if (unmounted.current) return;
      const grant = await ports.takeOver(runId, cur.device);
      held.current = runId;
      if (unmounted.current) {
        release();
        return;
      }
      // The runner also stops it when it sees the run taken over; a second stop is harmless.
      await ports.stopRun(runId).catch(() => {});
      if (unmounted.current) return;
      view.clear();
      subs.current.push(
        ports.terminal.onData((id, bytes) => {
          if (id === runId) view.write(bytes);
        }),
        ports.terminal.onExit((id) => {
          if (id !== runId) return;
          ptyOpen.current = false;
          release();
          view.write(`\r\n${DIM}● Session ended${OFF}\r\n`);
          go("ended");
        }),
      );
      view.fit();
      const { cols, rows } = view.size();
      ptyOpen.current = true;
      await ports.terminal.open({
        runId,
        diId: grant.diId,
        wakeId: grant.wakeId,
        sessionId: grant.sessionId,
        useProjectFolder: grant.useProjectFolder,
        claudePath: cur.claudePath,
        ...(cur.seat ? { seat: cur.seat, agentName: cur.diName.slice(0, 60) } : {}),
        cols,
        rows,
      });
      if (unmounted.current) return;
      if (modeRef.current === "taking") go("interactive");
      view.focus();
    } catch (e) {
      ptyOpen.current = false;
      const taken = held.current !== null;
      release();
      if (unmounted.current) return;
      setError(errorText(e));
      go(taken ? "ended" : "watch");
    } finally {
      busy.current = false;
    }
  }

  const name = run?.diName ?? "D.I.";
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        side="right"
        className="w-full gap-0 sm:max-w-3xl"
        onClick={stop}
        onContextMenu={stop}
        onKeyDown={stop}
        onCloseAutoFocus={returnFocus}
        onEscapeKeyDown={(e) => {
          // Esc belongs to Claude Code once the session is yours, and a
          // take-over isn't left halfway.
          if (modeRef.current !== "watch") e.preventDefault();
        }}
        onInteractOutside={(e) => {
          // A stray click outside doesn't end the session.
          if (modeRef.current !== "watch") e.preventDefault();
        }}
      >
        <SheetHeader className="pr-12">
          <SheetTitle>{name}'s session</SheetTitle>
          <SheetDescription>{DESCRIPTION[mode]}</SheetDescription>
          {mode === "watch" || mode === "taking" ? (
            <div className="flex items-center gap-3 pt-1">
              <Button
                size="sm"
                disabled={mode === "taking" || !view}
                onClick={() => void takeOver()}
              >
                Take over
              </Button>
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}
        </SheetHeader>
        <div
          ref={setHost}
          data-slot="run-terminal"
          className="min-h-0 flex-1 overflow-hidden bg-background p-2 font-mono text-xs text-foreground"
        />
      </SheetContent>
    </Sheet>
  );
}
