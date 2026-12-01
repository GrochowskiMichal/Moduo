// The Moduo connector, for scripts. The harness has one Moduo connection: the session's moduo
// connector, signed in with OAuth (docs/decisions/workflow.md). A script can't borrow that
// sign-in, so it never calls Moduo itself. It replays the connector's answers from a calls
// file; when an answer is missing it prints the calls the agent still has to make and exits 3.
// The agent makes each call through the moduo connector, records the answer, and runs the same
// command again, until it exits 0. Writes are replayed too, so a re-run never repeats one.
//
//   <cmd> --moduo <file>                         a fresh file for each command run (answers
//                                                are replayed, so an old file gives old reads)
//   bun scripts/agent/connector-bridge.ts record <file> <tool> '<args json>' [result file]
//                                                records one answer (result on stdin when no
//                                                file); args exactly as the script printed them
//   … record <file> <tool> '<args json>' --error '<message>'
//                                                records a call that failed (replayed as an error)
//
// File: {"calls": [{"tool": "tasks_list", "args": {...}, "result": <the connector's JSON>}]}

import { existsSync, readFileSync, writeFileSync } from "node:fs";

import type { Rpc } from "./moduo-sync";

export const NEED_CALLS_EXIT = 3;

export interface Call {
  tool: string;
  args: Record<string, unknown>;
  result?: unknown;
}

/** Thrown by a bridge Rpc for a call the file has no answer for (after recording it). */
export class NeedCall extends Error {
  constructor(readonly call: Call) {
    super(`connector answer needed: ${call.tool}`);
  }
}

function canon(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === "object")
    return Object.fromEntries(
      Object.keys(v as object)
        .sort()
        .map((k) => [k, canon((v as Record<string, unknown>)[k])]),
    );
  return v;
}

/** One key per call, whatever the key order of its args. */
export const callKey = (tool: string, args: Record<string, unknown>) =>
  `${tool} ${JSON.stringify(canon(args))}`;

export function readCalls(file: string): Call[] {
  if (!existsSync(file)) return [];
  const raw = readFileSync(file, "utf8").trim();
  if (!raw) return [];
  const calls = (JSON.parse(raw) as { calls?: Call[] }).calls;
  return Array.isArray(calls) ? calls : [];
}

export interface Bridge {
  rpc: Rpc;
  /** The calls asked for that the file can't answer, in the order first asked, once each. */
  missing: Call[];
}

/** An Rpc over recorded answers. A connector error is recorded as {"error": "..."} and thrown. */
export function bridgeFrom(calls: readonly Call[]): Bridge {
  const answers = new Map(calls.map((c) => [callKey(c.tool, c.args), c.result]));
  const missing: Call[] = [];
  const asked = new Set<string>();
  const rpc: Rpc = async (tool, args) => {
    const key = callKey(tool, args);
    if (answers.has(key)) {
      const result = answers.get(key);
      const err = (result as { error?: unknown } | null)?.error;
      if (typeof err === "string" && Object.keys(result as object).length === 1)
        throw new Error(err);
      return result;
    }
    if (!asked.has(key)) {
      asked.add(key);
      missing.push({ tool, args });
    }
    throw new NeedCall({ tool, args });
  };
  return { rpc, missing };
}

export const bridgeFile = (file: string) => bridgeFrom(readCalls(file));

/** The value after `--moduo`, or null. */
export function moduoFile(argv: readonly string[]): string | null {
  const at = argv.indexOf("--moduo");
  if (at < 0) return null;
  const file = argv[at + 1];
  if (!file || file.startsWith("--")) throw new Error("--moduo needs a file path");
  return file;
}

/** The message a script prints when it needs answers, and the exit code that goes with it. */
export function needCallsText(file: string, missing: readonly Call[]): string {
  const lines = missing.map((c) => `  ${c.tool} ${JSON.stringify(c.args)}`);
  return [
    `Moduo connector calls needed (${missing.length}). Make each one with the moduo connector's tool of the same name,`,
    `record each answer with: bun scripts/agent/connector-bridge.ts record ${file} <tool> '<args>' <<'JSON' … JSON`,
    `(a call that failed: record it with --error '<message>' after the args, never the error text as an answer), then run the same command again.`,
    ...lines,
  ].join("\n");
}

/** Prints the missing calls and exits 3 when there are any. */
export function exitIfMissing(file: string, b: Bridge): void {
  if (b.missing.length === 0) return;
  console.log(needCallsText(file, b.missing));
  process.exit(NEED_CALLS_EXIT);
}

/** Adds (or replaces) one answer in the file. */
export function record(file: string, tool: string, args: Record<string, unknown>, result: unknown) {
  const key = callKey(tool, args);
  const calls = readCalls(file).filter((c) => callKey(c.tool, c.args) !== key);
  calls.push({ tool, args, result });
  writeFileSync(file, `${JSON.stringify({ calls }, null, 2)}\n`);
}

async function main([cmd, file, tool, argsJson, resultFile, message]: string[]): Promise<void> {
  if (cmd !== "record" || !file || !tool || !argsJson)
    throw new Error(
      "usage: connector-bridge.ts record <file> <tool> '<args json>' [result file | --error <message>]",
    );
  const args = JSON.parse(argsJson) as Record<string, unknown>;
  if (resultFile === "--error") {
    if (!message) throw new Error("--error needs the message");
    record(file, tool, args, { error: message });
    console.log("recorded " + tool + " (error)");
    return;
  }
  const text = resultFile
    ? readFileSync(resultFile, "utf8")
    : await new Response(Bun.stdin.stream()).text();
  let result: unknown;
  try {
    result = JSON.parse(text);
  } catch {
    result = text.trim();
  }
  record(file, tool, args, result);
  console.log(`recorded ${tool}`);
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(`connector-bridge: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
