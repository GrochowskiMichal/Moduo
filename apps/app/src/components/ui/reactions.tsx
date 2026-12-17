import { SmilePlus } from "lucide-react";
import * as React from "react";

import { loadEmojiNames, useEmojiName } from "@/lib/emoji-names";
import { cn } from "@/lib/utils";

import { chipClasses } from "./chip";
import { IconButton } from "./icon-button";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

/**
 * The reaction component (chat-v2 §6 and §17, CH16a, CH49; kit addition #32):
 * one look for reactions on chat messages and on task and note comments.
 *
 * - `Reactions` — the chips under a message or comment: the emoji, its count,
 *   yours on the neutral active fill (R5); on hover a card with the emoji
 *   large, its name and who reacted. A click adds or takes back yours.
 * - `QuickReactionRow` — your quick row (up to six), then "Customize…" and,
 *   when the full picker is wired (CV-7b), "Any emoji".
 * - `ReactionButton` — the ☺ button that opens your quick row in a popover.
 *
 * Domain-free: callers pass the labels ("Thumbs up", "You and Anna") and,
 * for keys that aren't a standard emoji (a workspace's `:name:`), how to draw
 * them (`glyph`); without it a key is drawn as its text.
 */

/**
 * How a key is drawn; null or absent = as its text. `at`: in a chip, in a
 * chip's hover card (large), or elsewhere (the quick row).
 */
type GlyphOf = (key: string, at?: "chip" | "preview") => React.ReactNode | null;

function Glyph({ k, glyph, at }: { k: string; glyph?: GlyphOf; at?: "chip" | "preview" }) {
  return (
    <span
      aria-hidden
      className={cn(at === "preview" ? previewGlyph : emojiGlyph, "inline-flex items-center")}
    >
      {glyph?.(k, at) ?? k}
    </span>
  );
}

const emojiGlyph = "text-base leading-none";
const previewGlyph = "text-4xl leading-none";

/**
 * A chip's hover card (after Slack's): the emoji large, who reacted, and its
 * name: the caller's ("Thumbs up", a custom `:name:`), else the standard one
 * ("Tooth"), loaded with the card. No name is shown rather than the emoji again.
 */
function ReactionCard({ r, glyph }: { r: ReactionItem; glyph?: GlyphOf }) {
  const lookUp = unnamed(r, glyph);
  const standard = useEmojiName(r.key, lookUp);
  const name = lookUp ? standard : r.label;
  return (
    <TooltipContent className="flex max-w-56 flex-col items-center gap-1.5 px-3 py-2 text-center">
      <Glyph k={r.key} glyph={glyph} at="preview" />
      <span className="flex flex-col gap-0.5">
        <span className="font-medium text-foreground">{r.who}</span>
        {name ? <span className="text-muted-foreground">{name}</span> : null}
      </span>
    </TooltipContent>
  );
}

/** The caller gave no name beyond the emoji itself, and it isn't a custom
 * `:name:` (drawn or not, the standard names can't name it). */
const unnamed = (r: ReactionItem, glyph?: GlyphOf) =>
  r.label === r.key && !r.key.startsWith(":") && !glyph?.(r.key);

const prefetchNames = () => {
  loadEmojiNames().catch(() => {});
};

/** A reaction chip on top of the xs chip: 12 px count, a little less room on
 * the emoji's side (its glyph carries its own side bearing). */
const reactionChip = "hit-min ps-1 pe-1.5 text-xs font-medium tabular-nums";

type ReactionItem = {
  /** The emoji (the stored key). */
  key: string;
  count: number;
  /** I reacted with it. */
  mine: boolean;
  /** Spoken name of the emoji ("Thumbs up"; any other emoji as itself). */
  label: string;
  /** Who reacted, for the hover ("You, Mike and Anna"). */
  who: string;
};

function Reactions({
  items,
  onToggle,
  disabled,
  trailing,
  glyph,
  className,
}: {
  items: readonly ReactionItem[];
  /** Draws a key that isn't a standard emoji (a custom one's image). */
  glyph?: GlyphOf;
  onToggle?: (key: string, on: boolean) => void;
  /** Read-only (nobody may react here): the chips still say who reacted. */
  disabled?: boolean;
  /** After the chips (e.g. a `ReactionButton` that shows on hover). */
  trailing?: React.ReactNode;
  className?: string;
}) {
  if (items.length === 0 && !trailing) return null;
  return (
    <div data-slot="reactions" className={cn("flex flex-wrap items-center gap-1", className)}>
      {items.map((r) => (
        <Tooltip key={r.key}>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-pressed={r.mine}
              aria-label={`${r.label}: ${r.who}`}
              aria-disabled={disabled || undefined}
              // An unnamed emoji: start loading the names on approach, so its
              // card has one when it opens.
              onPointerEnter={unnamed(r, glyph) ? prefetchNames : undefined}
              onFocus={unnamed(r, glyph) ? prefetchNames : undefined}
              onClick={() => {
                if (!disabled) onToggle?.(r.key, !r.mine);
              }}
              className={cn(
                chipClasses({ size: "xs", active: r.mine, interactive: !disabled }),
                reactionChip,
                // The app keeps the arrow on its buttons; a reaction you can
                // click takes the hand (Maciej, 2026-12-15).
                !disabled && "cursor-pointer",
                // Yours: the chip's set look (active fill, hairline). Anyone
                // else's: a quiet fill and no ring, so a row of them stays calm.
                r.mine
                  ? "text-foreground"
                  : cn(
                      "bg-state-hover text-muted-foreground ring-0",
                      !disabled && "hover:bg-state-active",
                    ),
              )}
            >
              {/* The glyph's own 14 px, line height 1: the emoji's ink then sits on
                  the chip's centre. A text-size class here would also reset the
                  line height (tailwind-merge) and lift the emoji. */}
              <Glyph k={r.key} glyph={glyph} at="chip" />
              {/* Trimmed to the digits' height, so the count sits on the chip's
                  centre (Geist keeps descender room under digits that have none). */}
              <span className="leading-none [text-box:trim-both_cap_alphabetic]">{r.count}</span>
            </button>
          </TooltipTrigger>
          <ReactionCard r={r} glyph={glyph} />
        </Tooltip>
      ))}
      {trailing}
    </div>
  );
}

const quickButton = cn(
  "flex size-(--ctrl-h-sm) shrink-0 items-center justify-center rounded-md",
  "outline-none transition-colors duration-(--motion-fade) ease-(--ease-out) hover:bg-state-hover",
  "focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-state-active",
);

function QuickReactionRow({
  keys,
  mine,
  labelOf,
  onPick,
  onCustomize,
  onAnyEmoji,
  glyph,
  className,
}: {
  /** Your quick row, resolved (up to six). */
  keys: readonly string[];
  /** The keys I already reacted with (pressed). */
  mine?: ReadonlySet<string>;
  labelOf: (key: string) => string;
  /** A key, and whether it becomes mine (`!mine.has(key)`). */
  onPick: (key: string, on: boolean) => void;
  /** "Customize…": opens Settings → Chat. */
  onCustomize?: () => void;
  /** "Any emoji": the full picker (CV-7b). Absent until it exists. */
  onAnyEmoji?: () => void;
  /** Draws a key that isn't a standard emoji (a custom one's image). */
  glyph?: GlyphOf;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <div role="group" aria-label="Your quick reactions" className="flex items-center gap-0.5">
        {keys.map((key) => {
          const on = mine?.has(key) ?? false;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              aria-label={labelOf(key)}
              onClick={() => onPick(key, !on)}
              className={quickButton}
            >
              <Glyph k={key} glyph={glyph} />
            </button>
          );
        })}
        {onAnyEmoji ? (
          <button
            type="button"
            aria-label="Any emoji"
            onClick={onAnyEmoji}
            className={cn(quickButton, "text-muted-foreground")}
          >
            <SmilePlus aria-hidden className="size-icon" />
          </button>
        ) : null}
      </div>
      {onCustomize ? (
        <button
          type="button"
          onClick={onCustomize}
          className={cn(
            "self-start rounded-sm px-1.5 font-sans text-xs text-muted-foreground",
            "outline-none transition-colors duration-(--motion-fade) ease-(--ease-out)",
            "hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
          )}
        >
          Customize…
        </button>
      ) : null}
    </div>
  );
}

function ReactionButton({
  label = "React",
  size = "sm",
  className,
  ...row
}: Omit<React.ComponentProps<typeof QuickReactionRow>, "className"> & {
  label?: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const close = (run?: () => void) =>
    run
      ? () => {
          setOpen(false);
          run();
        }
      : undefined;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <IconButton icon={SmilePlus} label={label} size={size} className={className} />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-auto p-1">
        <QuickReactionRow
          {...row}
          onPick={(key, on) => {
            row.onPick(key, on);
            setOpen(false);
          }}
          onCustomize={close(row.onCustomize)}
          onAnyEmoji={close(row.onAnyEmoji)}
        />
      </PopoverContent>
    </Popover>
  );
}

export type { GlyphOf, ReactionItem };
export { QuickReactionRow, ReactionButton, Reactions };
