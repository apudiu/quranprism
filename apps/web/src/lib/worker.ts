import { whenIdle } from "~/lib/idle";

/** Starts the service worker, once the page has what it needs itself. Never in development. */
export function startWorker(): void {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  const start = (): void => {
    // Not installable then, and nothing else is missing.
    whenIdle(() => void navigator.serviceWorker.register("/sw.js").catch(() => undefined));
  };
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
}
