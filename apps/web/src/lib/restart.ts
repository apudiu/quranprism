// In the small script inside the page: it has to be there when the app is not.
const KEY = "qp.web.restart";
/** So long after one try there may be another. */
const AGAIN_MS = 60_000;

/** Whether nothing was tried a moment ago. Writes down that it is tried now. */
function mayTry(): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY));
    if (Date.now() - last < AGAIN_MS) return false;
    sessionStorage.setItem(KEY, `${Date.now()}`);
    return true;
  } catch {
    // Without a place to count it would go on for ever.
    return false;
  }
}

/**
 * On a weak connection one of the scripts may not come, and then the app never starts: the page
 * can be read, and none of its buttons does anything. It is loaded once more then, and what came
 * the first time is there already. Nothing can be playing yet.
 */
export function restartWithoutApp(reload = () => location.reload()): void {
  window.addEventListener(
    "error",
    (e) => {
      if (!(e.target instanceof HTMLScriptElement) || !mayTry()) return;
      if (navigator.onLine) setTimeout(reload, 1_000);
      else window.addEventListener("online", reload, { once: true });
    },
    // An error of a script does not come up to the window.
    { capture: true },
  );
}
