// HW-10 — Focus's expanded view (studio-group1.js `expanded1`): the whole
// queue as two-line rows, checked ones struck through in place, and "Add a
// task to your queue". The header's "Open in Tasks" is the box's own.

import { WidgetState } from "../../kit/widget-state";
import type { ExpandedSlotProps } from "../../registry/widget-slots";
import { FocusExpandedView } from "./focus-parts";
import { FOCUS_ERROR_TITLE, TASKS_DONE_DRAWING, useFocusWidget } from "./focus-widget";

export function FocusExpanded({ widget, canWrite, item }: ExpandedSlotProps) {
  const { rows, actions, add, source } = useFocusWidget(widget.id, widget.config, canWrite);
  if (source.loading && source.updatedAt === null && rows.length === 0) {
    return <WidgetState kind="loading" />;
  }
  if (source.error && source.updatedAt === null && rows.length === 0) {
    return (
      <WidgetState
        kind="error"
        title={FOCUS_ERROR_TITLE}
        onRetry={() => void source.reload().catch(() => {})}
      />
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {rows.length === 0 ? (
        <WidgetState kind="empty" title="Your queue is empty" illustration={TASKS_DONE_DRAWING} />
      ) : null}
      <FocusExpandedView
        rows={rows}
        actions={actions}
        canWrite={canWrite}
        item={item}
        onAdd={add}
      />
    </div>
  );
}
