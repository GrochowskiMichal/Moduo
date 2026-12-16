// HW-3 — a widget's expanded view (H20 a, H22 a, H23 a, H24 a, H25 a): one
// centred box of 960 × 640 over a dimmed Home, for every widget. No motion
// (H62 b). Two views in the one box, as the studio draws them (`expanded1`,
// Inbox's settings frame, `g5settings`):
//   content   header: the title (the person's name for it, HW-7), the
//             widget's header extras, the gear, "Open in <module>" and close;
//             body: the widget's expanded slot (registry/widget-slots.tsx), or
//             its tile drawn large until its block lands.
//   settings  header: back, "<Kind> settings", close; body: the live tile at
//             its true size beside the form: Name (HW-7), Title row, Size,
//             then the widget's own options.
// Both the live tile and the large fallback are second, live copies of the
// body: `inert` stops input, not effects, so a body's timers, fetches and
// listeners run twice while the box is open. Bodies keep shared state in
// stores (the focus timer, Soundspace) so the copies agree.

import { ArrowLeft, ExternalLink, Settings2, X } from "lucide-react";
import {
  createContext,
  lazy,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  Suspense,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";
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
import { TileBoxProvider, TileNameProvider } from "../kit/tile-box";
import { allowedSizesFor, widgetLink, widgetMeta } from "../registry/catalog";
import { widgetSlots } from "../registry/widget-slots";
import { openModuleRoute } from "../widget-nav";
import { isTitleHidden, namePatch, titleRowPatch, widgetName } from "../widget-settings";
import { useWidgetGate, WidgetBody, WidgetPlaceholder } from "./widget-body";
import { type TilePreview, WidgetFrame } from "./widget-frame";

export type ExpandedViewKind = "content" | "settings";

/** The form column's narrowest width (px): a wider live tile goes above it. */
const FORM_MIN_W = 280;
/** The gap between the live tile and the form (px), as drawn: the body's gap-10. */
const SETTINGS_GAP = 40;

/**
 * The Name field's own chunk (HW-7): not needed at first paint, so it is
 * fetched once the page is idle. Settings that open before then draw it a
 * moment late; the box's own open fetches it too.
 */
const loadNameField = () => import("./widget-name-field");
const WidgetNameField = lazy(() => loadNameField().then((m) => ({ default: m.WidgetNameField })));
if (typeof window !== "undefined") {
  const whenIdle =
    window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 1500));
  whenIdle(() => void loadNameField());
}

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

/** Stop the second half of the double-click that opened the box (detail counts the clicks). */
function swallowDoubleClick(e: ReactMouseEvent, openedAt: number) {
  if (e.detail > 1 && performance.now() - openedAt < DOUBLE_CLICK_MS) {
    e.preventDefault();
    e.stopPropagation();
  }
}

/** An element's width inside its padding (the room the tile and form share). */
function contentWidth(el: HTMLElement): number {
  const style = getComputedStyle(el);
  const pad = Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight);
  return el.clientWidth - (Number.isNaN(pad) ? 0 : pad);
}

/** An element's content width, followed as the window (and so the box) resizes. */
function useContentWidth(): [(el: HTMLElement | null) => void, number] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!el) return;
    const read = () => setWidth(contentWidth(el));
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return [setEl, width];
}

/** "4x2" → "4×2", as the size picker draws it. */
function spanLabel(size: WidgetSize): string {
  return size.replace("x", "×");
}

const NO_BOX: TileBox = { width: 0, height: 0 };

function sameBox(a: TileBox, b: TileBox): boolean {
  return a.width === b.width && a.height === b.height;
}

/**
 * The grid tile's size in px, outside and inside its border (layout sizes, so
 * edit mode's ease-down doesn't shrink them), followed as it changes: the live
 * tile beside the settings is drawn at exactly this size. It looks for the
 * tile again whenever the widget changes (a resize, a layout refresh that
 * redrew the grid).
 */
function useGridTileBox(widget: WidgetInstance): TilePreview {
  const [box, setBox] = useState<TilePreview>({ outer: NO_BOX, inner: NO_BOX });
  useLayoutEffect(() => {
    const el = document.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(widget.id)}"]`);
    if (!el) return;
    const read = () => {
      const next = {
        outer: { width: el.offsetWidth, height: el.offsetHeight },
        inner: { width: el.clientWidth, height: el.clientHeight },
      };
      setBox((prev) =>
        sameBox(prev.outer, next.outer) && sameBox(prev.inner, next.inner) ? prev : next,
      );
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [widget]);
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
  /**
   * Where focus goes when the box closes (HW-4: the tile it opened from). By
   * default the dialog gives it back to what had it before, which may be the
   * tile's ⋯ (its tooltip would open again after a mouse close).
   */
  onReturnFocus?: () => void;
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
  onReturnFocus,
}: ExpandedViewProps) {
  const [headerExtra, setHeaderExtra] = useState<HTMLElement | null>(null);
  const [openedAt] = useState(() => performance.now());
  // Settings are a click away: have the Name field ready before then.
  useEffect(() => {
    void loadNameField();
  }, []);
  const meta = isKnownKind(widget.type) ? widgetMeta(widget.type) : null;
  const known = meta !== null;
  const label = meta?.label ?? "Widget";
  // The content view is titled by the person's name for the widget (HW-7);
  // its settings stay "<Kind> settings", as the studio draws them (g5settings).
  const name = widgetName(widget.config);
  const link = meta ? widgetLink(meta, widget.config) : null;
  const module = link?.module ?? meta?.moduleLabel ?? meta?.label;
  const openModule = link
    ? () => {
        onClose();
        openModuleRoute(link.route, link.search);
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
        // A field that owns Esc (HW-44: naming a habit) takes it to cancel its
        // edit; the box stays open.
        onEscapeKeyDown={(e) => {
          const target = e.target as HTMLElement | null;
          if (target?.closest?.("[data-own-escape]")) e.preventDefault();
        }}
        onCloseAutoFocus={(e) => {
          if (!onReturnFocus) return;
          e.preventDefault();
          onReturnFocus();
        }}
        // A double-click on a tile: its second press lands in the box the first
        // click just opened, or on the scrim. It neither presses a control nor
        // closes the box.
        onPointerDownOutside={(e) => {
          if (performance.now() - openedAt < DOUBLE_CLICK_MS) e.preventDefault();
        }}
        onMouseDownCapture={(e) => swallowDoubleClick(e, openedAt)}
        onClickCapture={(e) => swallowDoubleClick(e, openedAt)}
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
                {name ?? label}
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
      <TileActionsProvider actions={actions}>
        <TileNameProvider name={widgetName(widget.config)}>{body}</TileNameProvider>
      </TileActionsProvider>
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
  const preview = useGridTileBox(widget);
  const [measure, room] = useContentWidth();
  const { Settings } = widgetSlots(widget.type);
  const sizes = isKnownKind(widget.type) ? allowedSizesFor(widget.type) : [];
  const meta = isKnownKind(widget.type) ? widgetMeta(widget.type) : null;
  // Side by side while the tile leaves the form its room; else the tile goes above.
  const beside = room === 0 || preview.outer.width + SETTINGS_GAP + FORM_MIN_W <= room;

  return (
    <div
      ref={measure}
      // gap-10 is SETTINGS_GAP: change them together.
      className={
        beside
          ? "flex min-h-0 flex-1 items-start gap-10 overflow-auto p-4 scrollbar-thin"
          : "flex min-h-0 flex-1 flex-col gap-6 overflow-auto p-4 scrollbar-thin"
      }
    >
      <div className="flex shrink-0 flex-col gap-2">
        <p className="text-xs text-subtle-foreground">At rest on Home. It changes as you edit.</p>
        <div data-live-tile="">
          <WidgetFrame widget={widget} preview={preview} />
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-5">
        {/* A face has no title row (H75 a): no name to show and no switch for one. */}
        {meta && !meta.face ? (
          <Suspense fallback={null}>
            <WidgetNameField
              value={widgetName(widget.config) ?? ""}
              kindLabel={meta.label}
              onChange={(name) => updateConfig(namePatch(name))}
            />
          </Suspense>
        ) : null}
        {meta?.face || meta?.titleless ? null : (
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
        )}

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
