// The small mark beside a richer card's site name (CF-7, frame 9a), one
// colour (the text's): Figma and Loom drawn from the prototype's shapes,
// YouTube a play badge, GitHub and Google by what the link is.

import {
  BookMarked,
  CircleDot,
  ClipboardList,
  File,
  FileText,
  GitCommitHorizontal,
  GitPullRequest,
  MessagesSquare,
  Presentation,
  Sheet,
  Tag,
} from "lucide-react";

import type { LinkPreview } from "./store";

const CLASS = "size-3 shrink-0";

function Figma() {
  return (
    <svg viewBox="0 0 12 18" aria-hidden className={CLASS} fill="currentColor">
      <path d="M3 0h3v6H3a3 3 0 0 1 0-6z" />
      <path d="M6 0h3a3 3 0 0 1 0 6H6z" opacity=".7" />
      <path d="M3 6h3v6H3a3 3 0 0 1 0-6z" opacity=".85" />
      <circle cx="9" cy="9" r="3" opacity=".6" />
      <path d="M3 12h3v3a3 3 0 1 1-3-3z" opacity=".75" />
    </svg>
  );
}

function Loom() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      className={CLASS}
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
    >
      <path d="M12 2v6M12 16v6M2 12h6M16 12h6m-17.1-7.1 4.2 4.2m5.8 5.8 4.2 4.2M4.9 19.1l4.2-4.2m5.8-5.8 4.2-4.2" />
    </svg>
  );
}

function YouTube() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={CLASS} fill="currentColor">
      <path d="M2.5 7.2a3 3 0 0 1 2.1-2.1C6.5 4.6 12 4.6 12 4.6s5.5 0 7.4.5a3 3 0 0 1 2.1 2.1c.5 1.9.5 4.8.5 4.8s0 2.9-.5 4.8a3 3 0 0 1-2.1 2.1c-1.9.5-7.4.5-7.4.5s-5.5 0-7.4-.5a3 3 0 0 1-2.1-2.1C2 14.9 2 12 2 12s0-2.9.5-4.8ZM10 15.2l5.2-3.2L10 8.8v6.4Z" />
    </svg>
  );
}

function github(kind: string | undefined) {
  if (kind?.startsWith("Pull request")) return <GitPullRequest aria-hidden className={CLASS} />;
  if (kind?.startsWith("Issue")) return <CircleDot aria-hidden className={CLASS} />;
  if (kind?.startsWith("Discussion")) return <MessagesSquare aria-hidden className={CLASS} />;
  if (kind === "Commit") return <GitCommitHorizontal aria-hidden className={CLASS} />;
  if (kind === "Release") return <Tag aria-hidden className={CLASS} />;
  return <BookMarked aria-hidden className={CLASS} />;
}

function google(kind: string | undefined) {
  if (kind === "Spreadsheet") return <Sheet aria-hidden className={CLASS} />;
  if (kind === "Presentation") return <Presentation aria-hidden className={CLASS} />;
  if (kind === "Form") return <ClipboardList aria-hidden className={CLASS} />;
  if (kind === "File") return <File aria-hidden className={CLASS} />;
  return <FileText aria-hidden className={CLASS} />;
}

export function SiteIcon({ preview }: { preview: Pick<LinkPreview, "provider" | "kind"> }) {
  switch (preview.provider) {
    case "figma":
      return <Figma />;
    case "loom":
      return <Loom />;
    case "youtube":
      return <YouTube />;
    case "github":
      return github(preview.kind);
    case "google":
      return google(preview.kind);
    default:
      return null;
  }
}
