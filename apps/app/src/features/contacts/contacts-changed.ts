// Contacts changed somewhere other than its own page (the bar's New → Person / Company,
// SN-10): the page re-reads its directory, so the new person shows without a reload.

const CONTACTS_CHANGED_EVENT = "moduo:contacts:changed";

export function announceContactsChanged(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CONTACTS_CHANGED_EVENT));
}

export function onContactsChanged(handler: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CONTACTS_CHANGED_EVENT, handler);
  return () => window.removeEventListener(CONTACTS_CHANGED_EVENT, handler);
}
