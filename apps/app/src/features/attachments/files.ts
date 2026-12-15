// Getting files out of drag and paste events, plus the small file actions the
// strip and viewer share (AT-2). With `dragDropEnabled: false` on the desktop
// window, a Finder drop arrives as the same HTML5 `File`s the web gets.

import type { LucideIcon } from "lucide-react";
import {
  File as FileIcon,
  FileArchive,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
} from "lucide-react";

import type { AttachmentRecord } from "@/lib/runtime.types";
import { originalIsItsOwnPreview } from "@/lib/uploads/pipeline";

/** Is a drag carrying files (not text, not an in-app dnd-kit drag)? */
export function dragHasFiles(dt: DataTransfer | null | undefined): boolean {
  if (!dt) return false;
  return Array.from(dt.types ?? []).includes("Files");
}

/** Files from a drop (directories and empty entries are left out). */
export function filesFromDataTransfer(dt: DataTransfer | null | undefined): File[] {
  if (!dt) return [];
  const out: File[] = [];
  if (dt.items && dt.items.length > 0) {
    for (const item of Array.from(dt.items)) {
      if (item.kind !== "file") continue;
      const entry = (
        item as DataTransferItem & {
          webkitGetAsEntry?: () => { isDirectory: boolean } | null;
        }
      ).webkitGetAsEntry?.();
      if (entry?.isDirectory) continue;
      const f = item.getAsFile();
      if (f) out.push(f);
    }
    return out;
  }
  return Array.from(dt.files ?? []);
}

/**
 * A clipboard's HTML that is a picture and nothing else: a browser's "Copy
 * image" puts the picture's file beside an `<img>` (in whatever wrapper markup
 * the browser adds), with no words and no other content.
 */
export function htmlIsOnlyImage(html: string): boolean {
  if (!html.trim() || typeof DOMParser === "undefined") return false;
  const body = new DOMParser().parseFromString(html, "text/html").body;
  if (body.querySelectorAll("img").length !== 1) return false;
  if ((body.textContent ?? "").trim()) return false;
  return !body.querySelector("table, video, audio, iframe, object, embed, svg, canvas, picture");
}

/**
 * Files a paste should attach: only when the clipboard holds files and no text
 * (a copied screenshot), so pasting text into a field stays a text paste. A
 * copied web picture counts too: its HTML is only the `<img>`, and any plain
 * text beside it is blank or the picture's own address.
 */
export function pastedFiles(dt: DataTransfer | null | undefined): File[] {
  if (!dt) return [];
  const types = Array.from(dt.types ?? []);
  if (types.includes("text/html")) {
    if (!htmlIsOnlyImage(dt.getData("text/html"))) return [];
    const plain = types.includes("text/plain") ? dt.getData("text/plain").trim() : "";
    if (plain && !/^https?:\/\/\S+$/i.test(plain)) return [];
  } else if (types.includes("text/plain")) return [];
  return filesFromDataTransfer(dt);
}

/** "1 file" / "3 files": the 📎 mark's spoken label, on every surface it shows (AT-3). */
export function filesLabel(n: number): string {
  return n === 1 ? "1 file" : `${n} files`;
}

export function isPreviewableImage(mime: string): boolean {
  return mime.startsWith("image/");
}

/**
 * The stored picture a tile (and the viewer, while the original loads) shows:
 * the preview, or a small image's original, which is its own preview
 * (MOD-132). Null: the file's type shows instead. An image whose preview is
 * missing for another reason (HEIC kept as HEIC, a preview that never
 * uploaded) stays a file tile, never a full-size original in a 64 px box.
 */
export function thumbnailPath(
  rec: Pick<
    AttachmentRecord,
    "previewPath" | "objectPath" | "mime" | "width" | "height" | "sizeBytes"
  >,
): string | null {
  if (rec.previewPath) return rec.previewPath;
  return rec.objectPath && originalIsItsOwnPreview(rec) ? rec.objectPath : null;
}

export function fileIconFor(mime: string): LucideIcon {
  if (mime.startsWith("image/")) return FileImage;
  if (mime.startsWith("video/")) return FileVideo;
  if (mime.startsWith("audio/")) return FileAudio;
  if (/zip|compressed|x-tar|gzip|x-7z|x-rar/.test(mime)) return FileArchive;
  if (/sheet|excel|csv/.test(mime)) return FileSpreadsheet;
  if (mime === "application/pdf" || mime.startsWith("text/") || /word|document/.test(mime)) {
    return FileText;
  }
  return FileIcon;
}

/** Save a blob under a file name (web and the desktop webview alike). */
export function saveBlob(fileName: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Give the download a moment to pick the URL up before letting it go.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The clipboard takes PNG only (reliably): convert anything else. */
export async function toPng(blob: Blob): Promise<Blob> {
  if (blob.type === "image/png") return blob;
  const bmp = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    canvas.getContext("2d")?.drawImage(bmp, 0, 0);
    const png = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/png"),
    );
    if (!png) throw new Error("Couldn't convert the image.");
    return png;
  } finally {
    bmp.close();
  }
}
