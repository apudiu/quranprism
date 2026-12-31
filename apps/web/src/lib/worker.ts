import { whenUsed } from "@qp/ui/overlay";

import { whenIdle } from "~/lib/idle";
import { FETCH_AHEAD } from "~/lib/worker-message";

/** Asks the worker of this page's own release for the pages that nobody has opened yet. */
function fetchAhead(registration: ServiceWorkerRegistration): void {
  const ask = (worker: ServiceWorker | null): void =>
    void (worker && whenIdle(() => worker.postMessage(FETCH_AHEAD)));
  // While a page of the last release is open somewhere, the one of this release waits, and can do this.
  ask(registration.installing ?? registration.waiting ?? registration.active);
  registration.addEventListener("updatefound", () => ask(registration.installing));
}

/**
 * Starts the service worker, once somebody uses the page and it has what it needs itself: whoever
 * only looks at one page needs none of it. Never in development.
 */
export function startWorker(): void {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  const start = (): void => {
    // Not installable then, and nothing else is missing.
    whenIdle(
      () =>
        void navigator.serviceWorker
          .register("/sw.js")
          .then(fetchAhead)
          .catch(() => undefined),
    );
  };
  whenUsed(() => {
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
  });
}
