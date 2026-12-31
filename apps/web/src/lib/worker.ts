import { whenUsed } from "@qp/ui/overlay";

import { whenIdle } from "~/lib/idle";

/**
 * Starts the service worker, once somebody uses the page and it has what it needs itself: whoever
 * only looks at one page needs none of it. Never in development.
 */
export function startWorker(): void {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  const start = (): void => {
    // Not installable then, and nothing else is missing.
    whenIdle(() => void navigator.serviceWorker.register("/sw.js").catch(() => undefined));
  };
  whenUsed(() => {
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
  });
}
