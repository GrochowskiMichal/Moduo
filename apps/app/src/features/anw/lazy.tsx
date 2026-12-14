// ANW's surfaces that sit on eager screens (the chat stream, the task panel,
// Home's Board widget) load their code on first use, so ANW stays out of the
// first-load bundle (`bun run size`). The gated ones fetch nothing while ANW
// is off: they rendered nothing then anyway.

import { type ComponentProps, type ComponentType, lazy, type ReactNode, Suspense } from "react";

import type { WidgetComponentProps } from "../dashboard/registry/types";
import type { ApprovalMessage } from "./approval-message";
import type { LeaseLine } from "./lease-line";
import type { QuestionCard } from "./question-message";
import { useAnw } from "./use-anw";
import type { WatchedItemWaitingLine } from "./watched-waiting-line";

function lazyPart<P extends object>(
  load: () => Promise<ComponentType<P>>,
  gated: boolean,
  fallback?: (props: P) => ReactNode,
): ComponentType<P> {
  const Part = lazy(() => load().then((C) => ({ default: C })));
  return function LazyPart(props: P) {
    const on = useAnw().enabled;
    if (gated && !on) return null;
    return (
      <Suspense fallback={fallback?.(props) ?? null}>
        <Part {...props} />
      </Suspense>
    );
  };
}

/** A proposal's approval card (ANW-9). */
export const LazyApprovalMessage = lazyPart<ComponentProps<typeof ApprovalMessage>>(
  () => import("./approval-message").then((m) => m.ApprovalMessage),
  false,
);
/** A D.I.'s question card (ANW-11); its own fallback shows while the code loads. */
export const LazyQuestionCard = lazyPart<ComponentProps<typeof QuestionCard>>(
  () => import("./question-message").then((m) => m.QuestionCard),
  false,
  (props) => props.fallback,
);
/** Who holds an item's lease (ANW-6). */
export const LazyLeaseLine = lazyPart<ComponentProps<typeof LeaseLine>>(
  () => import("./lease-line").then((m) => m.LeaseLine),
  true,
);
/** A pending proposal on an item, with its live signal (ANW-9). */
export const LazyWatchedItemWaitingLine = lazyPart<ComponentProps<typeof WatchedItemWaitingLine>>(
  () => import("./watched-waiting-line").then((m) => m.WatchedItemWaitingLine),
  true,
);
/** Home's Board widget (ANW-12). */
export const LazyBoardWidget = lazyPart<WidgetComponentProps>(
  () => import("../dashboard/ui/widgets/board-widget").then((m) => m.BoardWidget),
  true,
);
