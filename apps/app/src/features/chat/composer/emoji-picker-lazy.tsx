// The full emoji picker, loaded when first opened: the stream's rows and the
// hover toolbar offer it (CH29b "any emoji"), and they're drawn on screens that
// load first (Home), where the picker and its data would weigh on the first load.

import { lazy, Suspense } from "react";

const Picker = lazy(() => import("./emoji-picker").then((m) => ({ default: m.ChatEmojiPicker })));

export function LazyChatEmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  return (
    // The picker's own box while it loads, so the popover doesn't jump.
    <Suspense fallback={<div aria-busy className="h-80 w-80" />}>
      <Picker onPick={onPick} />
    </Suspense>
  );
}
