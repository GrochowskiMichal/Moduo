// Pure rules for onboarding's profile photo (AO-4, frames O1b and O1c in
// .design/auth-onboarding/prototypes/round-4.html): which files count as a
// photo, and the crop geometry. The DOM side (decoding, drawing) lives in
// photo-image.ts so these stay unit-testable.

/** The largest file the picker takes before cropping; the crop itself is far smaller. */
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

/** The exported avatar: a square JPEG, well under the avatars bucket's 4 MB cap. */
export const AVATAR_EXPORT_PX = 512;

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 3;

const PHOTO_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
]);

const PHOTO_EXTENSIONS = /\.(jpe?g|png|webp|gif|heic|heif)$/i;

/** What the file picker offers. */
export const PHOTO_ACCEPT =
  "image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.heic,.heif";

/**
 * Whether a picked or dropped file may be a photo. Browsers often give HEIC no
 * type, so an empty type falls back to the extension. Passing this is not
 * enough: the file must still decode (`loadPhoto`), and HEIC only decodes
 * where the webview can (Safari, the Mac app).
 */
export function mayBePhoto(file: { type: string; name: string; size: number }): boolean {
  if (file.size <= 0 || file.size > MAX_PHOTO_BYTES) return false;
  if (file.type) return PHOTO_TYPES.has(file.type.toLowerCase());
  return PHOTO_EXTENSIONS.test(file.name);
}

export type Size = { width: number; height: number };
export type Offset = { x: number; y: number };

/**
 * The scale at zoom 1: the photo just covers the crop box, so the box never
 * opens on an empty edge.
 */
export function baseScale(photo: Size, box: Size): number {
  return Math.max(box.width / photo.width, box.height / photo.height);
}

/**
 * Keeps the circle covered: the photo's centre may move from the box's centre
 * only as far as its scaled half-size exceeds the circle's radius.
 */
export function clampOffset(offset: Offset, photo: Size, scale: number, ring: number): Offset {
  const maxX = Math.max(0, (photo.width * scale - ring) / 2);
  const maxY = Math.max(0, (photo.height * scale - ring) / 2);
  return {
    x: Math.min(maxX, Math.max(-maxX, offset.x)),
    y: Math.min(maxY, Math.max(-maxY, offset.y)),
  };
}

/** Zooming keeps the point under the circle's centre in place, then re-clamps. */
export function offsetAfterZoom(
  offset: Offset,
  photo: Size,
  fromScale: number,
  toScale: number,
  ring: number,
): Offset {
  const k = toScale / fromScale;
  return clampOffset({ x: offset.x * k, y: offset.y * k }, photo, toScale, ring);
}

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/**
 * The square of the original photo under the circle, in the photo's own
 * pixels: what the export draws.
 */
export function cropRect(
  photo: Size,
  scale: number,
  offset: Offset,
  ring: number,
): { x: number; y: number; size: number } {
  const size = ring / scale;
  const cx = photo.width / 2 - offset.x / scale;
  const cy = photo.height / 2 - offset.y / scale;
  return { x: cx - size / 2, y: cy - size / 2, size };
}
