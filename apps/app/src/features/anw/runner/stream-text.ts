// Watch renders the run's stream as text (ANW-17, decision 25): one stream-json
// line → the terminal lines it reads as, with no LLM. Session start, what the
// D.I. says, each tool it calls (the progress phrase for a Moduo tool), and
// the end.

import { progressPhrase } from "./runner";

const ESC = "\x1b";
const DIM = "\x1b[2m";
const BOLD = "\x1b[1m";
const RED = "\x1b[31m";
const OFF = "\x1b[0m";

function parse(line: string): Record<string, unknown> | null {
  try {
    const j = JSON.parse(line) as unknown;
    return j && typeof j === "object" ? (j as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Terminal line breaks; no control bytes from the stream itself. */
function clean(text: string): string {
  return text.replaceAll(ESC, "").replace(/\r?\n/g, "\r\n").trimEnd();
}

function toolLine(name: string, input: Record<string, unknown>): string {
  const phrase = progressPhrase(name, input);
  if (phrase) return `${DIM}→ ${phrase}${OFF}`;
  const detail = JSON.stringify(input);
  return `${DIM}→ ${name}${detail && detail !== "{}" ? ` ${detail.slice(0, 120)}` : ""}${OFF}`;
}

/** An assistant message: its words and each tool it calls. */
function assistantText(j: Record<string, unknown>): string | null {
  const content = (j.message as { content?: unknown[] } | undefined)?.content ?? [];
  const out: string[] = [];
  for (const c of content as Record<string, unknown>[]) {
    if (c?.type === "text" && typeof c.text === "string" && c.text.trim()) out.push(clean(c.text));
    if (c?.type === "tool_use" && typeof c.name === "string") {
      out.push(toolLine(c.name, (c.input ?? {}) as Record<string, unknown>));
    }
  }
  return out.length ? out.join("\r\n") : null;
}

function resultText(j: Record<string, unknown>): string {
  const failed = j.is_error === true || (typeof j.subtype === "string" && j.subtype !== "success");
  return failed ? `${RED}● Stopped with an error${OFF}` : `${BOLD}● Done${OFF}`;
}

/** What one stream line reads as in the terminal; null for lines with nothing to show. */
export function streamText(line: string): string | null {
  const j = parse(line);
  if (!j) return line.trim() ? clean(line) : null;
  if (j.type === "system" && j.subtype === "init") return `${DIM}● Session started${OFF}`;
  if (j.type === "assistant") return assistantText(j);
  if (j.type === "result") return resultText(j);
  return null;
}
