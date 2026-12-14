/**
 * Leave the consent screen for the app's own address (its code, or its "no").
 * A seam of its own so the page's tests can see where it goes and when.
 */
export function goTo(url: string): void {
  window.location.assign(url);
}
