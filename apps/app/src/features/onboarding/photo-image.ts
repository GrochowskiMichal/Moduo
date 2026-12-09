// The DOM side of onboarding's photo (AO-4): decoding a picked file and
// drawing the crop. jsdom has neither image decoding nor canvas, so tests mock
// this module; the geometry it relies on is tested in photo-crop.test.ts.

import { AVATAR_EXPORT_PX } from "./photo-crop";

export type LoadedPhoto = {
  /** An object URL; the owner revokes it with `releasePhoto`. */
  url: string;
  width: number;
  height: number;
};

/**
 * Decodes the file once. Resolves null for anything the webview can't read
 * (a renamed file, HEIC outside Safari), which the step shows as the
 * not-a-photo line rather than an error.
 */
export async function loadPhoto(file: File): Promise<LoadedPhoto | null> {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch {
    URL.revokeObjectURL(url);
    return null;
  }
  if (!image.naturalWidth || !image.naturalHeight) {
    URL.revokeObjectURL(url);
    return null;
  }
  return { url, width: image.naturalWidth, height: image.naturalHeight };
}

export function releasePhoto(photo: LoadedPhoto | null): void {
  if (photo) URL.revokeObjectURL(photo.url);
}

/**
 * Draws the square under the circle into a 512 × 512 JPEG, from the same
 * decoded element the crop shows, so the upload matches the preview.
 */
export async function renderCrop(
  image: HTMLImageElement,
  rect: { x: number; y: number; size: number },
): Promise<File> {
  // The element on screen decodes the blob on its own: a quick Use photo must
  // not draw it before it has.
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_EXPORT_PX;
  canvas.height = AVATAR_EXPORT_PX;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas unavailable");
  context.imageSmoothingQuality = "high";
  // JPEG has no transparency: a transparent PNG would otherwise turn black.
  context.fillStyle = "white";
  context.fillRect(0, 0, AVATAR_EXPORT_PX, AVATAR_EXPORT_PX);
  context.drawImage(
    image,
    rect.x,
    rect.y,
    rect.size,
    rect.size,
    0,
    0,
    AVATAR_EXPORT_PX,
    AVATAR_EXPORT_PX,
  );
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.9),
  );
  if (!blob) throw new Error("Couldn't draw the photo");
  return new File([blob], "avatar.jpg", { type: "image/jpeg" });
}
