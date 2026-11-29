// Mail v4 search on the fixture engine (specs/mail-v4.md MV4-8): the v4 query fields
// (`has:pdf` / `has:image`, `larger:`) and `searchStream`, which reports matches newest
// first. Under `searchLoading` it stops at two, still searching (2a:search-loading).
// Installed for the `v4` world only; the random mailbox searches as before.

import type { MailSearchQuery, MailThreadRow } from "@/lib/runtime.types.mail-engine";

import type { FakeMailEngine } from "./fake-engine";
import type { FixtureMessage } from "./fixture";

const IMAGE_EXT = new Set(["jpg", "jpeg", "png", "gif", "heic", "webp"]);

/** A file's kind by its extension, as `has:` names it. */
export function fileKindOf(name: string): "pdf" | "image" | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (ext === "pdf") return "pdf";
  return IMAGE_EXT.has(ext) ? "image" : null;
}

/** The message holds a file of every kind asked, and one larger than `larger:`. */
export function fakeFileHit(m: FixtureMessage, q: MailSearchQuery): boolean {
  const kinds = q.fileKinds ?? [];
  if (!kinds.every((k) => m.attachmentNames.some((n) => fileKindOf(n) === k))) return false;
  const over = q.largerThanBytes ?? 0;
  return !over || m.attachmentNames.some((_, i) => (m.attachmentSizes?.[i] ?? 1024) > over);
}

export function v4SearchParts(engine: FakeMailEngine, scenario: ReadonlySet<string>) {
  engine.searchFilters = { fileKinds: true, largerThan: true };
  engine.searchStream = (input, onRows) => {
    let live = true;
    void engine.search({ ...input, limit: Number.MAX_SAFE_INTEGER }).then((rows) => {
      if (!live) return;
      const found = [...rows]
        .sort((a: MailThreadRow, b: MailThreadRow) => b.lastDateMs - a.lastDateMs)
        .slice(0, input.limit);
      if (scenario.has("searchLoading")) onRows(found.slice(0, 2), false);
      else onRows(found, true);
    });
    return () => {
      live = false;
    };
  };
}
