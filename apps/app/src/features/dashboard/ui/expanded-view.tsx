// HW-3 — a widget's expanded view (H20 a, H22 a, H23 a, H24 a, H25 a): one
// centred box of 960 × 640 over a dimmed Home, for every widget. No motion
// (H62 b). Two views in the one box, as the studio draws them (`expanded1`,
// Inbox's settings frame, `g5settings`):
//   content   header: the title, the widget's header extras, the gear,
//             "Open in <module>" and close; body: the widget's expanded slot
//             (registry/widget-slots.tsx), or its tile drawn large until its
//             block lands.
//   settings  header: back, "<Name> settings", close; body: the live tile at
//             its true size beside the form: Title row, Size, then the
//             widget's own options (Name comes first, HW-7).

import { ArrowLeft, ExternalLink, Settings2, X } from "lucide-react";
import { createContext, type ReactNode, useContext, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Eyebrow } from "@/components/ui/eyebrow";
import { IconButton } from "@/components/ui/icon-button";
import { SegmentedControl } from "@/components/ui/segmented-control";

import { isKnownKind } from "../engine/grid-engine";
import { SIZE_LABELS, type WidgetInstance, type WidgetSize } from "../engine/types";
import type { TileBox } from "../kit/fit";
import { type TileActions, TileActionsProvider } from "../kit/tile-actions";
import { TileBoxProvider } from "../kit/tile-box";
import { allowedSizesFor, widgetMeta } from "../registry/catalog";
import { widgetSlots } from "../registry/widget-slots";
import { openModuleRoute } from "../widget-nav";
import { isTitleHidden, titleRowPatch } from "../widget-settings";
import { useWidgetGate, WidgetBody, WidgetPlaceholder } from "./widget-body";
import { WidgetFrame } from "./widget-frame";

export type ExpandedViewKind = "content" | "settings";

/** The form column's narrowest width (px): a wider live tile goes above it. */
const FORM_MIN_W = 280;
/** The gap between the live tile and the form (px), as drawn. */
const SETTINGS_GAP = 40;

const HeaderExtraContext = createContext<HTMLElement | null>(null);

/**
 * Things a widget's expanded slot puts in the box's header, after the title
 * (Inbox's list switch, an account filter). Renders nothing outside the box.
 */
export function ExpandedHeaderExtra({ children }: { children: ReactNode }) {
  const host = useContext(HeaderExtraContext);
  return host ? createPortal(children, host) : null;
}

/** A press on the scrim this soon (ms) after opening is a double-click's second half. */
const DOUBLE_CLICK_MS = 400;

/** An element's width inside its padding (the room the tile and form share). */
function contentWidth(el: HTMLElement): number {
  const style = getComputedStyle(el);
  const pad = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight);
  return el.clientWidth - (Number.isNaN(pad) ? 0 : pad);
}

/** "4x2" → "4×2", as the size picker draws it. */
function spanLabel(size: WidgetSize): string {
  return size.replace("x", "×");
}

/**
 * The grid tile's size in px (layout size, so edit mode's ease-down doesn't
 * shrink it), followed as it changes: the live tile beside the settings is
 * drawn at exactly this size, and redraws when the size changes.
 */
function useGridTileBox(widgetId: string): TileBox {
  const [box, setBox] = useState<TileBox>({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = document.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(widgetId)}"]`);
    if (!el) return;
    const read = () =>
      setBox((prev: TileBox) =>
        prev.width === el.offsetWidth && prev.height === el.offsetHeight
          ? prev
          : { width: el.offsetWidth, height: el.offsetHeight },
      );
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [widgetId]);
  return box;
}

export interface ExpandedViewProps {
  widget: WidgetInstance;
  view: ExpandedViewKind;
  /** The row the tile was clicked on (H26 a). */
  item?: string;
  onView: (view: ExpandedViewKind) => void;
  onClose: () => void;
  updateConfig: (patch: Record<string, unknown>) => void;
  /** Whether the widget's page has room for it at this size. */
  canFit: (size: WidgetSize) => boolean;
  onResize: (size: WidgetSize) => void;
}

export function ExpandedView({
  widget,
  view,
  item,
  onView,
  onClose,
  updateConfig,
  canFit,
  onResize,
}: ExpandedViewProps) {
  const [headerExtra, setHeaderExtra] = useState<HTMLElement | null>(null);
  const [openedAt] = useState(() => performance.now());
  const meta = isKnownKind(widget.type) ? widgetMeta(widget.type) : null;
  const known = meta !== null;
  const label = meta?.label ?? "Widget";
  const route = meta?.openRoute;
  const module = meta?.moduleLabel ?? meta?.label;
  const openModule = route
    ? () => {
        onClose();
        openModuleRoute(route);
      }
    : null;

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        still
        showCloseButton={false}
        aria-describedby={undefined}
        // Focus the box itself, not its first button: that button's tooltip
        // would pop up over the header every time the box opens.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement | null)?.focus();
        }}
        // A double-click on a tile: its second press lands on the scrim. Don't
        // let it close the box the first click just opened.
        onPointerDownOutside={(e) => {
          if (performance.now() - openedAt < DOUBLE_CLICK_MS) e.preventDefault();
        }}
        className="flex h-(--home-expanded-h) w-(--home-expanded-w) max-w-none flex-col gap-0 overflow-hidden p-0"
      >
        <div className="flex h-(--home-expanded-head-h) shrink-0 items-center gap-2.5 border-b border-border pr-2.5 pl-4">
          {view === "settings" ? (
            <>
              <IconButton icon={ArrowLeft} label="Back" onClick={() => onView("content")} />
              <DialogTitle className="truncate font-sans text-base font-semibold">
                {label} settings
              </DialogTitle>
              <span className="flex-1" />
            </>
          ) : (
            <>
              <DialogTitle className="truncate font-sans text-base font-semibold">
                {label}
              </DialogTitle>
              <span ref={setHeaderExtra} className="flex min-w-0 items-center gap-2.5" />
              <span className="flex-1" />
              {known ? (
                <IconButton
                  icon={Settings2}
                  label="Widget settings"
                  onClick={() => onView("settings")}
                />
              ) : null}
              {openModule ? (
                <Button variant="ghost" size="sm" onClick={openModule}>
                  Open in {module}
                  <ExternalLink className="size-icon-sm" aria-hidden />
                </Button>
              ) : null}
            </>
          )}
          <DialogClose asChild>
            <IconButton icon={X} label="Close" />
          </DialogClose>
        </div>

        <HeaderExtraContext.Provider value={headerExtra}>
          {view === "settings" && known ? (
            <SettingsBody
              widget={widget}
              updateConfig={updateConfig}
              canFit={canFit}
              onResize={onResize}
            />
          ) : (
            <ContentBody
              widget={widget}
              item={item}
              onClose={onClose}
              onSettings={() => onView("settings")}
              openModule={openModule}
              updateConfig={updateConfig}
            />
          )}
        </HeaderExtraContext.Provider>
      </DialogContent>
    </Dialog>
  );
}

function ContentBody({
  widget,
  item,
  onClose,
  onSettings,
  openModule,
  updateConfig,
}: {
  widget: WidgetInstance;
  item?: string;
  onClose: () => void;
  onSettings: () => void;
  openModule: (() => void) | null;
  updateConfig: (patch: Record<string, unknown>) => void;
}) {
  const gate = useWidgetGate(widget);
  const { Expanded } = widgetSlots(widget.type);
  // Inside the box rows act (open their item); nothing expands further.
  const actions: TileActions = {
    expand: () => {},
    openSettings: onSettings,
    openModule,
    expanded: true,
  };

  let body: ReactNode;
  if (gate.kind === "placeholder") body = <WidgetPlaceholder>{gate.text}</WidgetPlaceholder>;
  else if (Expanded) {
    body = (
      <Expanded
        widget={widget}
        canWrite={gate.canWrite}
        updateConfig={updateConfig}
        item={item}
        close={onClose}
      />
    );
  } else {
    // No expanded slot yet: the tile, drawn large, until the widget's block.
    body = (
      <TileBoxProvider titleHidden>
        <WidgetBody widget={widget} />
      </TileBoxProvider>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-2.5 pb-4 scrollbar-thin">
      <TileActionsProvider actions={actions}>{body}</TileActionsProvider>
    </div>
  );
}

function SettingsBody({
  widget,
  updateConfig,
  canFit,
  onResize,
}: {
  widget: WidgetInstance;
  updateConfig: (patch: Record<string, unknown>) => void;
  canFit: (size: WidgetSize) => boolean;
  onResize: (size: WidgetSize) => void;
}) {
  const box = useGridTileBox(widget.id);
  const [room, setRoom] = useState(0);
  const { Settings } = widgetSlots(widget.type);
  const sizes = isKnownKind(widget.type) ? allowedSizesFor(widget.type) : [];
  // Side by side while the tile leaves the form its room; else the tile goes above.
  const beside = room === 0 || box.width + SETTINGS_GAP + FORM_MIN_W <= room;

  return (
    <div
      ref={(el) => {
        const width = el ? contentWidth(el) : room;
        if (width !== room) setRoom(width);
      }}
      className={
        beside
          ? "flex min-h-0 flex-1 items-start gap-10 overflow-auto p-4 scrollbar-thin"
          : "flex min-h-0 flex-1 flex-col gap-6 overflow-auto p-4 scrollbar-thin"
      }
    >
      <div className="flex shrink-0 flex-col gap-2">
        <p className="text-xs text-subtle-foreground">At rest on Home. It changes as you edit.</p>
        <div data-live-tile="">
          <WidgetFrame widget={widget} preview={box} />
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-5">
        {/* HW-7: the Name field goes here, above Title row. */}
        <div className="flex flex-col gap-2">
          <Eyebrow as="p">Title row</Eyebrow>
          <SegmentedControl
            aria-label="Title row"
            size="sm"
            className="self-start"
            value={isTitleHidden(widget.config) ? "hide" : "show"}
            items={[
              { value: "show", label: "Show" },
              { value: "hide", label: "Hide" },
            ]}
            onValueChange={(next) => updateConfig(titleRowPatch(next === "hide"))}
          />
        </div>

        {sizes.length > 0 ? (
          <div className="flex flex-col gap-2">
            <Eyebrow as="p">Size</Eyebrow>
            <SegmentedControl
              aria-label="Size"
              size="sm"
              className="self-start"
              value={widget.size}
              items={sizes.map((s) => ({
                value: s,
                label: spanLabel(s),
                ariaLabel: `${SIZE_LABELS[s]}, ${spanLabel(s)}`,
                disabled: s !== widget.size && !canFit(s),
              }))}
              onValueChange={(next) => {
                if (next && next !== widget.size) onResize(next as WidgetSize);
              }}
            />
          </div>
        ) : null}

        {Settings ? <Settings widget={widget} updateConfig={updateConfig} /> : null}
      </div>
    </div>
  );
}
