import { afterEach, beforeEach, describe, expect, it } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { DiTerminalOpen, DiTerminalPort, WakeClaim } from "../../../lib/runtime.types.anw";
import { feedRunStore } from "./run-feed";
import { runStore } from "./run-store";
import type { TerminalView } from "./terminal-view";
import { RunWatchLine, type WatchPorts } from "./watch-line";

const RUN = "11111111-2222-4333-8444-555555555555";
const CLAIM: WakeClaim = {
  runId: RUN,
  wakeId: "99999999-8888-4777-8666-555555555555",
  diId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
  diName: "D.I. Mike",
  threadRootId: "root-1",
  resumeSessionId: null,
  timeoutMinutes: 20,
  fromPrincipal: true,
};
const DEVICE = "Mike's Mac";

const init = JSON.stringify({ type: "system", subtype: "init", session_id: "sess-1" });
const readTasks = JSON.stringify({
  type: "assistant",
  message: { content: [{ type: "tool_use", name: "mcp__moduo__tasks_list", input: {} }] },
});
const said = JSON.stringify({
  type: "assistant",
  message: { content: [{ type: "text", text: "Two tasks are overdue." }] },
});

/** jsdom can't draw xterm: a terminal that keeps what it was given. */
function fakeTerminal() {
  const t = {
    text: "",
    input: null as ((d: string) => void) | null,
    disposed: false,
    view: null as TerminalView | null,
  };
  const view: TerminalView = {
    write: (d) => {
      t.text += typeof d === "string" ? d : new TextDecoder().decode(d);
    },
    clear: () => {
      t.text = "";
    },
    size: () => ({ cols: 100, rows: 30 }),
    fit: () => {},
    focus: () => {},
    onInput: (cb) => {
      t.input = cb;
      return () => {
        t.input = null;
      };
    },
    dispose: () => {
      t.disposed = true;
    },
  };
  t.view = view;
  return { t, create: async () => view };
}

function fakePorts() {
  const calls: string[] = [];
  let data: (runId: string, bytes: Uint8Array) => void = () => {};
  let exit: (runId: string, code: number | null) => void = () => {};
  const opened: DiTerminalOpen[] = [];
  const terminal: DiTerminalPort = {
    open: async (req) => {
      calls.push("open");
      opened.push(req);
    },
    write: async (runId, d) => {
      calls.push(`write ${runId} ${d}`);
    },
    resize: async () => {},
    close: async (runId) => {
      calls.push(`close ${runId}`);
      return true;
    },
    closeAll: async () => 0,
    onData: (cb) => {
      data = cb;
      return () => {};
    },
    onExit: (cb) => {
      exit = cb;
      return () => {};
    },
  };
  const ports: WatchPorts = {
    preflight: async () => {
      calls.push("preflight");
    },
    terminalClosed: async (runId, device) => {
      calls.push(`released ${runId} ${device}`);
    },
    takeOver: async (runId, device) => {
      calls.push(`takeOver ${runId} ${device}`);
      return {
        sessionId: "sess-1",
        wakeId: CLAIM.wakeId,
        diId: CLAIM.diId,
        useProjectFolder: true,
      };
    },
    stopRun: async (runId) => {
      calls.push(`stop ${runId}`);
    },
    terminal,
  };
  return {
    ports,
    calls,
    opened,
    pty: (s: string) => data(RUN, new TextEncoder().encode(s)),
    ptyExit: () => exit(RUN, 0),
  };
}

/** A run this computer claimed, fed the way the desktop runner feeds the store. */
async function runHere(seat?: string) {
  let line: (runId: string, l: string) => void = () => {};
  const fed = feedRunStore({
    server: {
      claim: async () => CLAIM,
      progress: async () => true,
      setSession: async () => true,
      finish: async () => "done",
      reset: async () => 0,
      heartbeat: async () => {},
      watch: () => () => {},
      runLine: async (runId, device) =>
        runId === RUN && device === DEVICE ? "msg-progress" : null,
      takeOver: async () => {
        throw new Error("not here");
      },
      terminalClosed: async () => {},
    },
    desktop: {
      start: async () => {},
      stop: async () => true,
      onLine: (cb) => {
        line = cb;
        return () => {};
      },
      onExit: () => () => {},
    },
    device: DEVICE,
    claudePath: null,
  });
  const stopLines = fed.desktop.onLine(() => {});
  await fed.server.claim(CLAIM.diId, DEVICE);
  if (seat) {
    await fed.desktop.start({
      runId: RUN,
      diId: CLAIM.diId,
      wakeId: CLAIM.wakeId,
      prompt: "You are D.I. Mike.",
      resumeSessionId: null,
      useProjectFolder: true,
      timeoutMinutes: 20,
      claudePath: null,
      seat,
      model: "auto",
      effort: "auto",
      agentName: CLAIM.diName,
    });
  }
  line(RUN, init);
  line(RUN, readTasks);
  await fed.server.progress(RUN, "Reading tasks");
  await waitFor(() => expect(runStore.runForMessage("msg-progress")).toBe(RUN));
  return { line: (l: string) => line(RUN, l), stopLines };
}

beforeEach(() => runStore.reset());
afterEach(cleanup);

describe("Watch and take over (AC25)", () => {
  it("Watch shows the live session; Take over resumes it interactively", async () => {
    const run = await runHere();
    const f = fakePorts();
    const term = fakeTerminal();

    // Another message of the thread, or a run on another computer: no Watch.
    const other = render(<RunWatchLine messageId="msg-other" ports={f.ports} />);
    expect(screen.queryByRole("button", { name: /watch/i })).toBe(null);
    other.unmount();

    render(<RunWatchLine messageId="msg-progress" ports={f.ports} createTerminal={term.create} />);
    fireEvent.click(await screen.findByRole("button", { name: /watch/i }));
    await screen.findByRole("dialog");

    // From the start of the run, then live.
    await waitFor(() => expect(term.t.text).toContain("Reading tasks"));
    expect(term.t.text).toContain("Session started");
    act(() => run.line(said));
    await waitFor(() => expect(term.t.text).toContain("Two tasks are overdue."));
    // Watching only: keys go nowhere.
    term.t.input?.("x");
    expect(f.calls.filter((c) => c.startsWith("write"))).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Take over" }));
    await waitFor(() => expect(f.calls).toContain("open"));
    // A check that this computer can open it, then the op, then the headless
    // run stops, then the pty opens.
    expect(f.calls.slice(0, 4)).toEqual([
      "preflight",
      `takeOver ${RUN} ${DEVICE}`,
      `stop ${RUN}`,
      "open",
    ]);
    expect(f.opened[0]).toEqual({
      runId: RUN,
      diId: CLAIM.diId,
      wakeId: CLAIM.wakeId,
      sessionId: "sess-1",
      useProjectFolder: true,
      claudePath: null,
      cols: 100,
      rows: 30,
    });

    // Interactive: the pty's bytes show, typed keys reach it.
    act(() => f.pty("Welcome back to Claude Code"));
    await waitFor(() => expect(term.t.text).toContain("Welcome back to Claude Code"));
    term.t.input?.("hi\r");
    expect(f.calls).toContain(`write ${RUN} hi\r`);

    // Closing the panel kills the session and frees the thread.
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(f.calls).toContain(`close ${RUN}`));
    expect(f.calls).toContain(`released ${RUN} ${DEVICE}`);
    expect(term.t.disposed).toBe(true);
    run.stopLines();
  });

  it("Take over opens on the seat the run started on (CREW-6)", async () => {
    await runHere("account2");
    expect(runStore.get(RUN)?.seat).toBe("account2");
    const f = fakePorts();
    const term = fakeTerminal();
    render(<RunWatchLine messageId="msg-progress" ports={f.ports} createTerminal={term.create} />);
    fireEvent.click(await screen.findByRole("button", { name: /watch/i }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Take over" }));
    await waitFor(() => expect(f.calls).toContain("open"));
    expect(f.opened[0]).toMatchObject({ seat: "account2", agentName: "D.I. Mike" });
  });

  it("a refused take-over leaves the run watched and says why", async () => {
    await runHere();
    const f = fakePorts();
    f.ports.takeOver = async () => {
      throw new Error("The session hasn't started yet. Try again in a moment.");
    };
    const term = fakeTerminal();
    render(<RunWatchLine messageId="msg-progress" ports={f.ports} createTerminal={term.create} />);
    fireEvent.click(await screen.findByRole("button", { name: /watch/i }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Take over" }));
    await screen.findByText("The session hasn't started yet. Try again in a moment.");
    expect(f.calls).not.toContain(`stop ${RUN}`);
    expect(f.calls).not.toContain("open");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(f.calls).not.toContain(`close ${RUN}`);
    expect(f.calls.some((c) => c.startsWith("released"))).toBe(false);
  });

  it("a computer that can't open the session never gives up the run", async () => {
    await runHere();
    const f = fakePorts();
    f.ports.preflight = async () => {
      throw new Error("This computer has no runner key for the D.I.");
    };
    const term = fakeTerminal();
    render(<RunWatchLine messageId="msg-progress" ports={f.ports} createTerminal={term.create} />);
    fireEvent.click(await screen.findByRole("button", { name: /watch/i }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Take over" }));
    await screen.findByText("This computer has no runner key for the D.I.");
    expect(f.calls.some((c) => c.startsWith("takeOver"))).toBe(false);
    // Still watching: Take over is offered again.
    screen.getByRole("button", { name: "Take over" });
  });

  it("the session ending frees the thread at once", async () => {
    await runHere();
    const f = fakePorts();
    const term = fakeTerminal();
    render(<RunWatchLine messageId="msg-progress" ports={f.ports} createTerminal={term.create} />);
    fireEvent.click(await screen.findByRole("button", { name: /watch/i }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Take over" }));
    await waitFor(() => expect(f.calls).toContain("open"));
    act(() => f.ptyExit());
    await screen.findByText("The session has ended.");
    expect(f.calls).toContain(`released ${RUN} ${DEVICE}`);
  });

  it("the store keeps a run from its start; an ended run offers no Watch", () => {
    runStore.claimed(CLAIM, DEVICE, null);
    for (let i = 0; i < 3; i += 1) runStore.line(RUN, `l${i}`);
    expect(runStore.get(RUN)?.lines).toEqual(["l0", "l1", "l2"]);
    runStore.lineMessage(RUN, "m");
    expect(runStore.runForMessage("m")).toBe(RUN);
    runStore.ended(RUN);
    // Ended: no Watch offered any more.
    expect(runStore.runForMessage("m")).toBe(null);
  });
});
