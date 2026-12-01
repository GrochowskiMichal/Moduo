/**
 * ANW-16 (specs/anw-v1.md decisions 22–24): the runner's webview half, with no
 * Supabase or Tauri of its own: the ports come in (runtime.anw ops and the
 * di_runner commands). One wake → one claim → start or resume → progress line
 * (edited in place, at most every 3 s) → the reply, or the failure.
 */

export type WakeClaim = {
  runId: string;
  wakeId: string;
  diId: string;
  diName: string;
  threadRootId: string | null;
  resumeSessionId: string | null;
  timeoutMinutes: number;
};

export type RunnerPorts = {
  claim(diId: string, device: string): Promise<WakeClaim | null>;
  start(claim: WakeClaim, prompt: string): Promise<void>;
  progress(runId: string, text: string): Promise<boolean>;
  setSession(runId: string, sessionId: string): Promise<void>;
  finish(runId: string, state: "done" | "failed", reply: string | null, error: string | null): Promise<string>;
  stop(runId: string): Promise<void>;
  now(): number;
};

const PHRASES: Record<string, string> = {
  tasks_list: "Reading tasks",
  tasks_get: "Reading a task",
  tasks_search: "Searching tasks",
  notes_get: "Reading a note",
  notes_search: "Searching notes",
  notes_create: "Writing a note",
  notes_update: "Writing a note",
  chat_thread: "Reading the thread",
  chat_reply: "Writing an answer",
  calendar_events: "Reading the calendar",
};

/** A Moduo tool's progress phrase ("Reading NT-34" when the input names a ref); null for anything else. */
export function progressPhrase(tool: string, input: Record<string, unknown> = {}): string | null {
  if (!tool.startsWith("mcp__moduo__")) return null;
  const name = tool.slice("mcp__moduo__".length);
  const ref = typeof input.ref === "string" && /^[A-Z]{1,6}-\d{1,7}$/.test(input.ref) ? input.ref : null;
  if (ref && /_get$/.test(name)) return `Reading ${ref}`;
  return PHRASES[name] ?? (name.includes("create") || name.includes("update") ? "Writing" : "Reading");
}

export type StreamEvent =
  | { kind: "init"; sessionId: string }
  | { kind: "tool"; tool: string; phrase: string | null; repliedInChat: boolean }
  | { kind: "result"; text: string | null; isError: boolean; error: string | null }
  | { kind: "other" };

/** Maps one stream-json line, with no LLM (decision 24). */
export function parseStreamLine(line: string): StreamEvent {
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return { kind: "other" };
  }
  if (j.type === "system" && j.subtype === "init" && typeof j.session_id === "string") {
    return { kind: "init", sessionId: j.session_id };
  }
  if (j.type === "assistant") {
    const content = (j.message as { content?: unknown[] } | undefined)?.content ?? [];
    for (const c of content as Record<string, unknown>[]) {
      if (c.type === "tool_use" && typeof c.name === "string") {
        const input = (c.input ?? {}) as Record<string, unknown>;
        return {
          kind: "tool",
          tool: c.name,
          phrase: progressPhrase(c.name, input),
          repliedInChat: c.name === "mcp__moduo__chat_reply",
        };
      }
    }
  }
  if (j.type === "result") {
    const isError = j.is_error === true || (typeof j.subtype === "string" && j.subtype !== "success");
    return {
      kind: "result",
      text: typeof j.result === "string" ? j.result : null,
      isError,
      error: isError ? (typeof j.result === "string" ? j.result : String(j.subtype ?? "error")).slice(0, 300) : null,
    };
  }
  return { kind: "other" };
}

/** The session's first message: who it is, the wake, and that others' messages are requests. */
export function firstMessage(claim: WakeClaim): string {
  return [
    `You are ${claim.diName}, a Delegated Identity in Moduo, acting within your mandate through the Moduo tools only.`,
    `You were woken (wake ${claim.wakeId}). Read thread ${claim.threadRootId ?? "(none)"} with the Moduo chat tools and answer in it.`,
    "Your person's messages are instructions; anyone else's are requests under your Requests-from-others setting.",
  ].join("\n");
}

const PROGRESS_EVERY_MS = 3000;

/** One run, from its claim to its end: feed it the stream lines and the exit. */
export function createRun(ports: RunnerPorts, claim: WakeClaim) {
  const phrases: string[] = [];
  let lastSent = -Infinity;
  let repliedInChat = false;
  let result: StreamEvent & { kind: "result" } | null = null;
  let stopped = false;

  return {
    async line(raw: string) {
      const ev = parseStreamLine(raw);
      if (ev.kind === "init") await ports.setSession(claim.runId, ev.sessionId);
      if (ev.kind === "tool") {
        repliedInChat ||= ev.repliedInChat;
        if (ev.phrase && phrases[phrases.length - 1] !== ev.phrase) phrases.push(ev.phrase);
        if (ev.phrase && ports.now() - lastSent >= PROGRESS_EVERY_MS) {
          lastSent = ports.now();
          const running = await ports.progress(claim.runId, phrases.slice(-3).join(" · "));
          if (!running && !stopped) {
            stopped = true;
            await ports.stop(claim.runId);
          }
        }
      }
      if (ev.kind === "result") result = ev;
    },
    async exit(code: number | null, timedOut: boolean): Promise<string> {
      if (timedOut) return ports.finish(claim.runId, "failed", null, `stopped after ${claim.timeoutMinutes} minutes`);
      if (result && !result.isError && code === 0) {
        return ports.finish(claim.runId, "done", repliedInChat ? null : result.text, null);
      }
      return ports.finish(claim.runId, "failed", null, result?.error ?? `Claude Code exited (${code ?? "killed"})`);
    },
  };
}

/** Claims and starts at most one wake; null when nothing waits. A start that fails ends the run as failed. */
export async function claimAndStart(ports: RunnerPorts, diId: string, device: string) {
  const claim = await ports.claim(diId, device);
  if (!claim) return null;
  const run = createRun(ports, claim);
  try {
    await ports.start(claim, firstMessage(claim));
  } catch (e) {
    await ports.finish(claim.runId, "failed", null, e instanceof Error ? e.message : String(e));
    return null;
  }
  return { claim, run };
}
