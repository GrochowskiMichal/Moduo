import { Minus, Plus } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { AuthCardBody } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";

import { YOU_COPY } from "./copy";
import {
  baseScale,
  clampOffset,
  clampZoom,
  cropRect,
  MAX_ZOOM,
  MIN_ZOOM,
  type Offset,
  offsetAfterZoom,
  type Size,
} from "./photo-crop";
import { type LoadedPhoto, renderCrop } from "./photo-image";

const KEY_STEP = 8;

/**
 * O1b: the photo under a circle. Dragging and zooming only change one
 * transform on one decoded image, so nothing reloads or flashes, and the
 * export draws from that same image.
 */
export function PhotoCrop({
  photo,
  onCancel,
  onUse,
  onFail,
}: {
  photo: LoadedPhoto;
  onCancel: () => void;
  onUse: (file: File) => void;
  onFail: () => void;
}) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<HTMLDivElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const [box, setBox] = useState<Size | null>(null);
  const [ring, setRing] = useState(0);
  const [zoom, setZoom] = useState(MIN_ZOOM);
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; from: Offset } | null>(null);
  // An export still drawing when the crop closes (Cancel, a new photo) is dropped.
  const live = useRef(true);

  // The control that opened the crop is gone: the crop takes focus, and its
  // arrow keys move the photo.
  useEffect(() => {
    live.current = true;
    boxRef.current?.focus();
    return () => {
      live.current = false;
    };
  }, []);

  // The box and circle sizes come from tokens: read them once laid out, and
  // again if the box was laid out at zero (a hidden window) and grows later.
  const readSizes = (): { box: Size; ring: number } | null => {
    const b = boxRef.current?.getBoundingClientRect();
    const r = ringRef.current?.getBoundingClientRect();
    if (!b?.width || !b.height || !r?.width) return null;
    return { box: { width: b.width, height: b.height }, ring: r.width };
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: reads refs only; runs once per mount
  useLayoutEffect(() => {
    const read = () => {
      const sizes = readSizes();
      if (!sizes) return;
      setBox(sizes.box);
      setRing(sizes.ring);
    };
    read();
    if (typeof ResizeObserver === "undefined" || !boxRef.current) return;
    const observer = new ResizeObserver(read);
    observer.observe(boxRef.current);
    return () => observer.disconnect();
  }, []);

  const natural: Size = { width: photo.width, height: photo.height };
  const base = box ? baseScale(natural, box) : 1;
  const scale = base * zoom;

  const move = (next: Offset) => setOffset(clampOffset(next, natural, scale, ring));

  const changeZoom = (next: number) => {
    const z = clampZoom(next);
    setOffset(offsetAfterZoom(offset, natural, base * zoom, base * z, ring));
    setZoom(z);
  };

  const apply = async () => {
    const image = imageRef.current;
    if (!image || saving) return;
    setSaving(true);
    try {
      // Fresh sizes: a crop measured at zero would export an empty square.
      const sizes = readSizes();
      if (!sizes) throw new Error("The crop has no size");
      const s = baseScale(natural, sizes.box) * zoom;
      const at = clampOffset(offset, natural, s, sizes.ring);
      const file = await renderCrop(image, cropRect(natural, s, at, sizes.ring));
      if (live.current) onUse(file);
    } catch {
      if (live.current) onFail();
    }
  };

  return (
    <AuthCardBody>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the crop takes arrow keys to move the photo */}
      <div
        ref={boxRef}
        data-slot="photo-crop"
        role="img"
        aria-label={YOU_COPY.cropArea}
        tabIndex={0}
        className="relative h-(--crop-h) cursor-grab touch-none overflow-hidden rounded-md bg-muted outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/50 active:cursor-grabbing"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, from: offset };
          try {
            // Keeps the drag when the pointer leaves the box; an untracked
            // pointer (a synthetic one) throws, and the drag still works inside.
            event.currentTarget.setPointerCapture(event.pointerId);
          } catch {}
        }}
        onPointerMove={(event) => {
          const d = drag.current;
          if (!d || d.id !== event.pointerId) return;
          move({ x: d.from.x + event.clientX - d.x, y: d.from.y + event.clientY - d.y });
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onKeyDown={(event) => {
          const step = event.shiftKey ? KEY_STEP * 4 : KEY_STEP;
          const delta: Record<string, Offset> = {
            ArrowLeft: { x: -step, y: 0 },
            ArrowRight: { x: step, y: 0 },
            ArrowUp: { x: 0, y: -step },
            ArrowDown: { x: 0, y: step },
          };
          if (event.key === "Escape") {
            event.preventDefault();
            onCancel();
            return;
          }
          const d = delta[event.key];
          if (!d) return;
          event.preventDefault();
          move({ x: offset.x + d.x, y: offset.y + d.y });
        }}
      >
        <img
          ref={imageRef}
          src={photo.url}
          alt=""
          draggable={false}
          className="pointer-events-none absolute top-1/2 left-1/2 max-w-none"
          style={{
            transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px)) scale(${scale})`,
          }}
        />
        <div
          ref={ringRef}
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-1/2 size-(--crop-ring) -translate-1/2 rounded-full shadow-(--shadow-crop-mask) outline-2 outline-foreground/85"
        />
      </div>
      <div className="flex h-5 items-center gap-3 text-muted-foreground">
        <Minus aria-hidden className="size-icon-sm shrink-0" />
        <Slider
          size="sm"
          thumbLabel={YOU_COPY.zoom}
          min={MIN_ZOOM}
          max={MAX_ZOOM}
          step={0.01}
          value={[zoom]}
          onValueChange={([z]) => changeZoom(z)}
        />
        <Plus aria-hidden className="size-icon-sm shrink-0" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
          {YOU_COPY.cancel}
        </Button>
        <Button type="button" onClick={() => void apply()} disabled={saving} aria-busy={saving}>
          {YOU_COPY.usePhoto}
        </Button>
      </div>
    </AuthCardBody>
  );
}
