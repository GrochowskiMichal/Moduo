// DB-5 — the registry-driven widget body: platform gate → permission gate →
// error boundary → the type's component. Injected by WidgetFrame in place of the
// DB-2 placeholder. Reads workspace permission + runtime capability defensively
// (defaults when there's no provider, so a bare WidgetFrame story still renders).
// HW-3: the gates are `useWidgetGate`, so the expanded view runs the same ones.

import { type ReactNode, useContext } from "react";

import { WorkspaceContext } from "@/features/workspaces/workspace-context";
import { getRuntime } from "@/lib/runtime";
import type { RuntimeCapabilities } from "@/lib/runtime.types";

import { ScopedSources } from "../context/page-scope";
import { useWidgetActions } from "../context/widget-actions-context";
import { isKnownKind } from "../engine/grid-engine";
import type { WidgetInstance, WidgetType } from "../engine/types";
import {
  isTypeAvailable,
  type LanePermissions,
  permissionFor,
  widgetMeta,
} from "../registry/catalog";
import { getWidgetComponent } from "../registry/widget-registry";
import { WidgetErrorBoundary } from "./widget-error-boundary";

const FALLBACK_CAPS: RuntimeCapabilities = {
  isDesktop: false,
  isWeb: true,
  hasEmail: false,
  hasTimeTracking: false,
  hasCalendarOAuth: false,
  hasLocalMnemonic: false,
  hasOfflineMode: false,
};

export function WidgetPlaceholder({ children }: { children: ReactNode }) {
  return (
    <div className="grid h-full place-items-center px-3 text-center">
      <p className="text-sm text-muted-foreground">{children}</p>
    </div>
  );
}

export type WidgetGate =
  { kind: "ok"; type: WidgetType; canWrite: boolean } | { kind: "placeholder"; text: string };

/**
 * Whether a placed widget may draw, and whether it may write: a kind this
 * client doesn't know, then the platform gate, then the permission gate.
 */
export function useWidgetGate(widget: WidgetInstance): WidgetGate {
  const ws = useContext(WorkspaceContext);
  const lanes: LanePermissions = {
    tasks: ws?.modulePermissions.tasks ?? "edit",
    notes: ws?.modulePermissions.notes ?? "edit",
  };
  const caps = getRuntime()?.capabilities ?? FALLBACK_CAPS;

  // A kind a newer client saved: kept in the layout, drawn as a quiet tile.
  if (!isKnownKind(widget.type)) {
    return { kind: "placeholder", text: "Update Moduo to see this widget" };
  }
  const meta = widgetMeta(widget.type);

  // Platform gate — email / time-tracking on a runtime without the capability
  // (the instance stays in the layout; only the body is a placeholder). AC8.
  // ANW is a workspace gate, not a platform one: the gallery applies it, and a
  // placed Board renders nothing itself while ANW is off (ANW-12).
  if (!isTypeAvailable(widget.type, { ...caps, anw: true })) {
    return { kind: "placeholder", text: "Available on the desktop app." };
  }

  // Permission gate — "none" placeholders (hidden from gallery elsewhere), "view"
  // renders read-only (canWrite=false), "edit"/"admin" is writable. AC8.
  const permission = permissionFor(widget.type, lanes);
  if (permission === "none") {
    return { kind: "placeholder", text: `No access to ${meta.moduleLabel ?? meta.label}.` };
  }
  return {
    kind: "ok",
    type: widget.type,
    canWrite: permission === "edit" || permission === "admin",
  };
}

export function WidgetBody({ widget }: { widget: WidgetInstance }) {
  const { updateConfig } = useWidgetActions();
  const gate = useWidgetGate(widget);
  if (gate.kind === "placeholder") return <WidgetPlaceholder>{gate.text}</WidgetPlaceholder>;

  const Component = getWidgetComponent(gate.type);
  return (
    <WidgetErrorBoundary resetKey={`${widget.id}:${widget.size}`}>
      {/* A kind that follows a page's scope reads its sources filtered to it (HW-6). */}
      <ScopedSources kind={widget.type}>
        <Component
          widget={widget}
          size={widget.size}
          canWrite={gate.canWrite}
          updateConfig={(patch) => updateConfig(widget.id, patch)}
        />
      </ScopedSources>
    </WidgetErrorBoundary>
  );
}
