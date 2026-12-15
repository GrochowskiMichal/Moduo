// The Home page owns its state (edit mode + the pager), but its chrome controls
// live in the app-chrome bottom bar — the slots the panel toggles occupy on other
// routes, empty on Home: the page DOTS on the left, the Edit/Done control on the
// right. These window events bridge the two (mirroring the email-unread-badge
// pattern), so DashboardPage stays self-contained (owns the state, works
// standalone in stories) and the chrome controls are thin remotes.

/** Home → chrome: current edit-mode state (dispatched on mount + on change). */
export const DASHBOARD_EDIT_CHANGED_EVENT = "moduo:dashboard:edit-changed";
/** Home → chrome: current pager shape, so the bottom-bar dots can render. */
export const DASHBOARD_PAGER_EVENT = "moduo:dashboard:pager";
/** Chrome → Home: toggle edit mode (the Edit/Done control was pressed). */
export const DASHBOARD_TOGGLE_EDIT_EVENT = "moduo:dashboard:toggle-edit";
/** Chrome → Home: a page action from the bottom-bar dots (switch / add / remove). */
export const DASHBOARD_PAGE_ACTION_EVENT = "moduo:dashboard:page-action";
/** Chrome → Home: open the Add-widget gallery (the edit-mode "Add" control). */
export const DASHBOARD_OPEN_GALLERY_EVENT = "moduo:dashboard:open-gallery";

/** One page as the dots show it (HW-6). */
export interface DashboardPagerPage {
  /** Its name on demand: its own, its scope's, or "Page N" (H7 b). */
  label: string;
  /** It has a "when": its dot is a ring (H87 a). */
  when: boolean;
}

export interface DashboardPagerInfo {
  count: number;
  activeIndex: number;
  /** HW-6: each page's name and ring. Absent: plain dots. */
  pages?: DashboardPagerPage[];
  /**
   * HW-6: the line by the dots for a moment: a page's name just after a switch,
   * the name and the reason when a "when" picked it, or a gone scope (once).
   */
  flash?: string | null;
  /** HW-6: the Page box is open (the page's name by the dots shows it pressed). */
  pageBoxOpen?: boolean;
}

export type DashboardPageAction =
  | { type: "goto"; index: number }
  | { type: "add" }
  | { type: "remove" }
  /** HW-6: open or close the Page box (the page's name by the dots, in edit mode). */
  | { type: "page-box" };

export function dispatchDashboardEditChanged(editing: boolean): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(DASHBOARD_EDIT_CHANGED_EVENT, { detail: { editing } }));
}

export function dispatchDashboardPager(info: DashboardPagerInfo): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(DASHBOARD_PAGER_EVENT, { detail: info }));
}

export function dispatchDashboardToggleEdit(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(DASHBOARD_TOGGLE_EDIT_EVENT));
}

export function dispatchDashboardPageAction(action: DashboardPageAction): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(DASHBOARD_PAGE_ACTION_EVENT, { detail: action }));
}

export function dispatchDashboardOpenGallery(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(DASHBOARD_OPEN_GALLERY_EVENT));
}
