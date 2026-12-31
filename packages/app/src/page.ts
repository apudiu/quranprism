/** Acts on the browser's document, below the router. */
import { dropUnsaved } from "@qp/ui/form/unsaved";

/** Takes the page off the screen, whatever the app is still waiting for. */
export function hidePage(): void {
  // What was typed goes with the account, and nobody is asked about it.
  dropUnsaved(true);
  document.documentElement.style.visibility = "hidden";
}

/** Another page is on its way. */
export const isPageHidden = (): boolean => document.documentElement.style.visibility === "hidden";

/** Loads another page from the server, leaving nothing of this one in memory. */
export function replacePage(url: string): void {
  dropUnsaved(true);
  location.replace(url);
}
