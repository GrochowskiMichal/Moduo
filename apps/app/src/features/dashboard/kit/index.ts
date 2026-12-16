// The Home widget kit (HW-2, specs/home-widgets.md §Fitting and §States).
// Every widget body draws through it; add to it rather than hand-build.
//
// Size and layout
//   <TileBoxProvider box? density? titleHidden?>  measures the tile (or takes a
//     fixed box) for everything below. The frame wraps each widget in one (HW-3).
//   useTileBox()       the tile's size in px. Pick a layout from px, never cells.
//   useTileLayout()    layoutFor(box): { pad, title, inner, split, leftWidth,
//     gutter, rightWidth, columns, sideBySide }. Title row from 160 px tall, a
//     split from 860 px inside, two columns from 1700 px, side by side past 1.7:1.
//   useRowHeights()    fixed row heights { one, two } for the tile's density.
//   fitRows(n, height, variants, { moreHeight?, columns? })  the richest row
//     that fits every item, else whole rows and "N more"; never 1 more. Shown 0
//     and more 0 means not even one row fits: draw another layout.
//   fitGroups(sizes, height, variants)  rows under group labels (days, lists;
//     HW-50): the same rule per group, a group starts only with its label and
//     one row, stops at the first it can't finish (a label is GROUP_LABEL_H).
//
// Drawing
//   <Tile name icon? right? onTitleClick?>  padding, title row, body column
//     (a row when split). The card around it is the frame's. A widget the
//     person renamed (HW-7) shows their name instead of `name`, in the title
//     and in <MoreLine name>: the frame provides it (TileNameProvider,
//     useTileName), so a body always passes its own name.
//   <TileList>  rows from the top; <TileRow height onClick? label?>  one
//     fixed-height row; with onClick the whole row opens it (a stretched button,
//     focus ring), and one-step controls in it go in <TileRowControl>, above
//     that button. <MoreLine count name? onClick?>{buttons}  pinned to the
//     bottom, says "Focus, 7 more" when the title row is hidden.
//   <Keep>  numbers, times and button labels: never cut (the fit check fails it).
//   <BigNumber value maxWidth maxHeight className?>  the largest of the five
//     display steps (32 48 64 88 120, tokens --text-display-*) that fits,
//     measured in the DOM; draws nothing when even 32 doesn't fit. useFitBig
//     (null: doesn't fit, pick another layout) for your own markup or to check.
//   TILE_FOCUS_RING, ROW_FOCUS_RING  the ring's classes.
//
// Click model (HW-3; the frame provides it, no-ops outside one)
//   A click anywhere on a tile expands it (the centred box); a control of the
//   body's own (a button, a link, a field) does its own thing and never
//   expands; ⌘-click (Ctrl elsewhere) anywhere on the tile, or the title,
//   opens the module. In normal mode only: edit mode moves tiles.
//   useTileActions()   { expand({ item? }), openSettings(), openModule | null,
//     expanded }. <Tile>'s title opens the module and <MoreLine> expands
//     unless you pass your own onClick.
//   useRowClick()      rowClick(item, openItem) for <TileRow onClick>: a plain
//     click expands on that row (H26 a), ⌘-click opens the item; inside the
//     expanded view a click opens the item. One-step controls (check, Join,
//     Got it, Start) go in <TileRowControl> and never expand.
//   <SetUpState title detail? illustration?>  an unset widget's one "Set up";
//     it opens the widget's settings.
//   The widget's own expanded view and settings form register in
//   registry/widget-slots.tsx (see its header).
//
// Keys (HW-4; the frame and the grid provide them, ui/tile-keys.tsx)
//   Every grid tile takes focus (one tab stop per page) with TILE_FOCUS_RING.
//   On a tile: arrows move between tiles, Enter expands, ⌘↵ opens the module,
//   Space presses the tile's ONE_STEP control, Tab enters its rows and
//   controls, Esc leaves. Inside: ↑/↓ step through rows and controls, Enter
//   on a row is its click (expand on that row), ⌘↵ its ⌘-click (open the
//   item), Space presses its TileRowControl, Esc goes back to the tile. Edit
//   mode: arrows move the tile, ⇧arrows step through its sizes. The keys are
//   the key table's (scopes home-tile, home-edit), so a body binds none.
//   So a body only: draws rows with <TileRow onClick> (a real button), puts
//   one-step row controls in <TileRowControl>, and spreads {...ONE_STEP} on
//   the tile's own one-step control (Start, Join). Use ROW_FOCUS_RING on its
//   own controls.
//
// States
//   <SourceGate source tile={{ name }} isEmpty empty={{ title }} errorTitle?
//     retryLabel?>{(stale) => body}  a source's data states: loading, first
//     failure (error with a retry), empty, or the body with `stale`
//     ("Updated 10:31", null when fresh) to place on its own line. Access
//     states (noAccess, notConnected, web) are yours: a WidgetState first.
//   <WidgetState kind title? detail? illustration? action? onRetry?>  loading,
//     empty, error, noAccess, notConnected, web; centred, a line drawing, the
//     module's words, no full stop (a full stop throws in development).
//   tileStatus(source, isEmpty), <Stale at>, updatedLabel(at)
//   ILLUSTRATIONS (empty, error, notConnected), <LineIllustration drawing width>
//
// Copy:  copyProblems(text, { emptyState? }) for middle dots, emoji and full stops.
//
// Fit check (AC3): every widget adds "Home fit/<Widget>" stories, one per size,
// each a <FitMatrix sizes={[size]}>{(size) => body}</FitMatrix> (seven windows
// from TILE_BOXES × densities × title row on and off), and lists them in
// FIT_STORIES. e2e/tests/visual/home-fit.spec.ts runs fitCheck over each tile.

export { BigNumber, type BigNumberProps, useFitBig } from "./big-number";
export { type CopyProblem, copyProblems, KIT_COPY } from "./copy";
export {
  DISPLAY_CLASS,
  DISPLAY_STEPS,
  type DisplayStep,
  fitRows,
  layoutFor,
  MORE_LINE_H,
  SPLIT_GUTTER,
  SPLIT_LEFT_MAX,
  SPLIT_LEFT_MIN,
  SPLIT_LEFT_SHARE,
  moreLabel,
  pickDisplayStep,
  type RowFit,
  type RowVariant,
  rowHeights,
  SIDE_BY_SIDE_RATIO,
  SPLIT_MIN,
  snapDisplay,
  TITLE_MIN,
  TITLE_ROW_H,
  type TileBox,
  type TileLayout,
  TWO_COLUMNS_MIN,
  tilePadding,
} from "./fit";
export { type FitProblems, fitCheck } from "./fit-check";
export { fitGroups, GROUP_LABEL_H, type GroupFit } from "./fit-groups";
export { FitMatrix, FitPage, FitTile } from "./fit-matrix";
export { FIT_STORIES, FIT_STORY_PREFIX, type FitStoryEntry } from "./fit-stories";
export { ROW_FOCUS_RING, TILE_FOCUS_RING } from "./focus-ring";
export { ONE_STEP, ONE_STEP_SELECTOR, ROW_CONTROL_SELECTOR } from "./keys";
export {
  ILLUSTRATIONS,
  type IllustrationKey,
  illustrationWidth,
  LineIllustration,
} from "./illustrations";
export {
  SourceGate,
  type SourceGateProps,
  type SourceSignals,
  type TileStatus,
  tileStatus,
} from "./source-gate";
export { SET_UP_LABEL, SetUpState, type SetUpStateProps } from "./set-up";
export { Stale, updatedLabel, updatedWhen } from "./stale";
export {
  Keep,
  MoreLine,
  type MoreLineProps,
  Tile,
  TileList,
  type TileProps,
  TileRow,
  TileRowControl,
  type TileRowProps,
} from "./tile";
export {
  type ExpandOptions,
  type TileActions,
  TileActionsProvider,
  useRowClick,
  useTileActions,
  wantsModule,
} from "./tile-actions";
export {
  TileBoxProvider,
  type TileBoxProviderProps,
  TileNameProvider,
  useRowHeights,
  useTileBox,
  useTileDensity,
  useTileLayout,
  useTileName,
} from "./tile-box";
export { TILE_BOXES, tileBoxFor, type WindowCells, windowLabel } from "./tile-boxes";
export {
  WIDGET_STATE_KINDS,
  WidgetState,
  type WidgetStateKind,
  type WidgetStateProps,
} from "./widget-state";
