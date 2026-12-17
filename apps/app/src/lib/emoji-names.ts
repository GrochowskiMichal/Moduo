// Every emoji's English name ("Tooth", "Party popper"), for a reaction's hover
// card. From Emojibase's data, the file the emoji picker already loads, so it
// is one shared chunk, fetched on first need and never at app start.

import * as React from "react";

type RawEmoji = { emoji: string; label: string; skins?: Array<{ emoji: string; label: string }> };

/** The emoji without its variation selectors: a stored "❤" and "❤️" are one. */
const bare = (emoji: string) => emoji.replace(/\uFE0F/g, "");

const firstUpper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

let names: ReadonlyMap<string, string> | null = null;
let loading: Promise<ReadonlyMap<string, string>> | null = null;

/** Build the lookup: each emoji and each of its skin tones, by its bare form. */
export function buildEmojiNames(raw: readonly RawEmoji[]): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  for (const e of raw) {
    map.set(bare(e.emoji), firstUpper(e.label));
    for (const s of e.skins ?? []) map.set(bare(s.emoji), firstUpper(s.label));
  }
  return map;
}

/** Load (once) every emoji's name. A failed load can be tried again. */
export function loadEmojiNames(): Promise<ReadonlyMap<string, string>> {
  loading ??= import("emojibase-data/en/data.json")
    .then((data) => {
      names = buildEmojiNames((data.default ?? data) as unknown as RawEmoji[]);
      return names;
    })
    .catch((error: unknown) => {
      loading = null;
      throw error;
    });
  return loading;
}

/** An emoji's name if the names are loaded; undefined before, or for a non-emoji. */
export function emojiName(emoji: string): string | undefined {
  return names?.get(bare(emoji));
}

/**
 * An emoji's name, loading the names when `enabled` (undefined until they
 * arrive, and when the load fails: the caller then just shows no name). Kept in
 * state: the React Compiler memoizes a value read from the module per input, so
 * a re-render alone would never see the names arrive.
 */
export function useEmojiName(emoji: string, enabled = true): string | undefined {
  const [name, setName] = React.useState(() => (enabled ? emojiName(emoji) : undefined));
  React.useEffect(() => {
    if (!enabled) return;
    let live = true;
    loadEmojiNames().then(
      () => {
        if (live) setName(emojiName(emoji));
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [emoji, enabled]);
  return enabled ? name : undefined;
}
