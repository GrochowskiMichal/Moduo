// A link's preview card under a message (CF-7, call 13; prototype round 6,
// frame 9a). Two shapes:
// - rich (a known site with a picture: Figma, Loom, YouTube, GitHub, Google):
//   the site's mark and name, the title, a wide picture; video (YouTube, Loom)
//   plays in place on click, the player loaded only then;
// - compact (any other site, or no picture): the domain, the title, one line
//   of description, a small square picture.
// The whole card opens the link in a new tab. The sender sees an × on hover
// (and ⋯ → Remove preview) that removes it for everyone.
//
// Text is the page's, drawn as text. Pictures come from Moduo's own storage
// with no referrer: the viewer's browser never asks the page's server. The
// player is the one exception, and only after a click.

import { Play, X } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { SiteIcon } from "./site-icon";
import type { LinkPreview } from "./store";

/** "2:41", "1:02:05". */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${rest}` : `${m}:${rest}`;
}

function Picture({ src, className }: { src: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      draggable={false}
      onError={() => setFailed(true)}
      className={cn("size-full object-cover", className)}
    />
  );
}

/** The title is the card's link: stretched over the whole card, under its buttons. */
function TitleLink({ preview, href, rich }: { preview: LinkPreview; href: string; rich: boolean }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "font-medium text-md text-foreground outline-none",
        "after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring",
        rich ? "line-clamp-2" : "truncate",
      )}
    >
      {preview.title}
    </a>
  );
}

function SiteLine({ preview }: { preview: LinkPreview }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
      <SiteIcon preview={preview} />
      <span className="truncate">{preview.site}</span>
      {preview.kind && preview.provider ? (
        <span className="truncate text-subtle-foreground">{preview.kind}</span>
      ) : null}
    </span>
  );
}

function RemoveButton({ onRemove }: { onRemove: () => void }) {
  return (
    <button
      type="button"
      aria-label="Remove preview"
      title="Remove preview"
      onClick={(e) => {
        e.stopPropagation();
        onRemove();
      }}
      className={cn(
        // A card fill, so it reads over a compact card's picture too.
        "absolute top-2 right-2 z-10 grid size-5.5 place-items-center rounded-sm bg-card text-subtle-foreground",
        "opacity-0 transition-opacity duration-(--motion-fade) ease-(--ease-out)",
        "group-hover/msg:opacity-100 group-hover/preview:opacity-100 focus-visible:opacity-100",
        "hover:bg-state-active hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      )}
    >
      <X aria-hidden className="size-3.5" />
    </button>
  );
}

/** The wide picture; for video, a play button over it and the player once pressed. */
function Thumb({ preview }: { preview: LinkPreview }) {
  const [playing, setPlaying] = useState(false);
  if (preview.embed && playing) {
    return (
      <div className="relative z-10 mt-2 aspect-video overflow-hidden rounded-md ring-1 ring-hairline ring-inset">
        <iframe
          src={preview.embed}
          title={preview.title}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="strict-origin-when-cross-origin"
          className="size-full border-0"
        />
      </div>
    );
  }
  return (
    <div className="relative mt-2 h-33 overflow-hidden rounded-md bg-state-hover ring-1 ring-hairline ring-inset">
      {preview.image ? <Picture src={preview.image} /> : null}
      {preview.embed ? <PlayOverlay preview={preview} onPlay={() => setPlaying(true)} /> : null}
    </div>
  );
}

function PlayOverlay({ preview, onPlay }: { preview: LinkPreview; onPlay: () => void }) {
  return (
    <>
      <button
        type="button"
        aria-label={`Play ${preview.title}`}
        onClick={(e) => {
          e.stopPropagation();
          onPlay();
        }}
        className="absolute inset-0 z-10 grid place-items-center outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <span className="grid size-12 place-items-center rounded-full bg-card text-foreground shadow-sm ring-1 ring-hairline transition-transform duration-(--motion-fade) ease-(--ease-out) group-hover/preview:scale-105">
          <Play aria-hidden className="ml-0.5 size-4.5 fill-current" />
        </span>
      </button>
      {preview.duration ? (
        <span className="absolute right-2.5 bottom-2.5 z-10 rounded-sm bg-card px-1.5 text-2xs leading-5 text-foreground tabular-nums">
          {formatDuration(preview.duration)}
        </span>
      ) : null}
    </>
  );
}

const FRAME =
  "group/preview relative mt-2 mb-1 flex w-100 max-w-full rounded-lg ring-1 ring-hairline ring-inset";

export function LinkPreviewCard({
  preview,
  href,
  onRemove,
  className,
}: {
  preview: LinkPreview;
  /** The link as the message holds it (what the card opens). */
  href: string;
  /** The sender's ×; absent for everyone else. */
  onRemove?: () => void;
  className?: string;
}) {
  const rich = !!preview.provider && (!!preview.image || !!preview.embed);
  const remove = onRemove ? <RemoveButton onRemove={onRemove} /> : null;
  if (rich) {
    return (
      <div
        data-slot="link-preview"
        data-shape="rich"
        className={cn(FRAME, "flex-col gap-1 px-3.5 pt-3 pb-3.5", className)}
      >
        <SiteLine preview={preview} />
        <TitleLink preview={preview} href={href} rich />
        <Thumb preview={preview} />
        {remove}
      </div>
    );
  }
  return (
    <div
      data-slot="link-preview"
      data-shape="compact"
      className={cn(FRAME, "items-center gap-3 py-2.5 pr-2.5 pl-3.5", className)}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.75">
        <SiteLine preview={preview} />
        <TitleLink preview={preview} href={href} rich={false} />
        {preview.description ? (
          <span className="truncate text-xs text-muted-foreground">{preview.description}</span>
        ) : null}
      </div>
      {preview.image ? (
        <div className="size-14 shrink-0 overflow-hidden rounded-md ring-1 ring-hairline ring-inset">
          <Picture src={preview.image} />
        </div>
      ) : null}
      {remove}
    </div>
  );
}
