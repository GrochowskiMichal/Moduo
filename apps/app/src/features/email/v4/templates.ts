// Mail v4 templates (specs/mail-v4.md §4, 14 a; #templates): a settings item of kind
// `template` (it syncs like a snippet) with a name, an optional subject and
// recipients, a body with {blanks} and the files it names. Applying one fills the
// subject (a new email), the recipients, the body and the files; a blank Moduo
// knows ({first name}, {topic}) is filled and highlighted for checking, the rest
// stay open, drawn dashed, until you type over them.

import type { EmailSettingsItem } from "@/lib/runtime.types.email";

export type V4Template = {
  id: string;
  name: string;
  subject: string;
  to: string[];
  cc: string[];
  body: string;
  /** The files the template names. Bytes can't ride in a settings item (64 KB cap). */
  files: { filename: string; size: number }[];
};

const str = (v: unknown) => (typeof v === "string" ? v : "");
const strs = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

/** Templates from the settings mirror, in their position order. */
export function templatesFromItems(items: readonly EmailSettingsItem[]): V4Template[] {
  return items
    .filter((i) => i.kind === "template" && i.deletedAt === null && str(i.value.name).trim())
    .sort((a, b) => a.position - b.position)
    .map((i) => ({
      id: i.id,
      name: str(i.value.name).trim(),
      subject: str(i.value.subject),
      to: strs(i.value.to),
      cc: strs(i.value.cc),
      body: str(i.value.body),
      files: (Array.isArray(i.value.files) ? i.value.files : [])
        .map((f) => (f && typeof f === "object" ? (f as Record<string, unknown>) : {}))
        .map((f) => ({
          filename: str(f.filename),
          size: typeof f.size === "number" ? f.size : 0,
        }))
        .filter((f) => f.filename),
    }));
}

const BLANK = /\{([^{}\n]+)\}/g;

/** The template's distinct blanks, in order. */
export function templateBlanks(t: Pick<V4Template, "subject" | "body">): string[] {
  const seen: string[] = [];
  for (const m of `${t.subject}\n${t.body}`.matchAll(BLANK)) {
    const key = m[1]!.trim().toLowerCase();
    if (!seen.includes(key)) seen.push(key);
  }
  return seen;
}

/** "3 blanks", "+2 files" (files win, as #templates draws them), or nothing. */
export function templateMeta(t: V4Template): string {
  if (t.files.length > 0) return `+${t.files.length} ${t.files.length === 1 ? "file" : "files"}`;
  const n = templateBlanks(t).length;
  return n === 0 ? "" : `${n} ${n === 1 ? "blank" : "blanks"}`;
}

export type TemplateContext = {
  recipient?: { name: string; email: string } | null;
  me?: { name: string; email: string } | null;
  /** The conversation's subject: {topic} is its part before the colon. */
  subject?: string | null;
};

function nameParts(name: string, email: string) {
  const full = name.trim() || email.split("@")[0] || "";
  const parts = full.split(/\s+/).filter(Boolean);
  return { first: parts[0] ?? "", last: parts.length > 1 ? parts.at(-1)! : "", full };
}

/** "Spring campaign: hero photos" → "spring campaign". */
function topicOf(subject: string | null | undefined): string {
  const bare = (subject ?? "").replace(/^\s*((re|fwd?):\s*)+/i, "").trim();
  const head = bare.split(":")[0]?.trim() ?? "";
  if (!head || head === bare) return "";
  return head.charAt(0).toLowerCase() + head.slice(1);
}

/** What Moduo can fill a blank with; "" when it can't. */
export function blankValue(key: string, ctx: TemplateContext): string {
  const r = ctx.recipient ? nameParts(ctx.recipient.name, ctx.recipient.email) : null;
  const me = ctx.me ? nameParts(ctx.me.name, ctx.me.email) : null;
  switch (key.trim().toLowerCase()) {
    case "first name":
      return r?.first ?? "";
    case "last name":
      return r?.last ?? "";
    case "name":
      return r?.full ?? "";
    case "email":
      return ctx.recipient?.email ?? "";
    case "my name":
      return me?.full ?? "";
    case "my first name":
      return me?.first ?? "";
    case "my email":
      return ctx.me?.email ?? "";
    case "topic":
      return topicOf(ctx.subject);
    default:
      return "";
  }
}

export type TemplateSegment =
  | { kind: "text"; text: string }
  /** `filled`: Moduo filled it, highlighted to check. `open`: drawn dashed as "blank: {key}". */
  | { kind: "blank"; state: "filled" | "open"; key: string; text: string };

/** The body as lines of segments, its blanks filled where Moduo can. */
export function templateLines(body: string, ctx: TemplateContext): TemplateSegment[][] {
  return body.split("\n").map((line) => {
    const out: TemplateSegment[] = [];
    let at = 0;
    for (const m of line.matchAll(BLANK)) {
      if (m.index! > at) out.push({ kind: "text", text: line.slice(at, m.index) });
      const key = m[1]!.trim();
      const value = blankValue(key, ctx);
      out.push(
        value
          ? { kind: "blank", state: "filled", key, text: value }
          : { kind: "blank", state: "open", key, text: `blank: ${key}` },
      );
      at = m.index! + m[0].length;
    }
    if (at < line.length) out.push({ kind: "text", text: line.slice(at) });
    return out;
  });
}

/** A subject's known blanks filled; the rest stay as typed for you to fill. */
export function templateSubject(subject: string, ctx: TemplateContext): string {
  return subject.replace(BLANK, (whole, key: string) => blankValue(key, ctx) || whole);
}

/** "Send with 1 blank unfilled?" */
export function unfilledQuestion(n: number): string {
  return `Send with ${n} ${n === 1 ? "blank" : "blanks"} unfilled?`;
}
