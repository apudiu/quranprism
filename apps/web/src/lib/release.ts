import { isPlaying } from "~/lib/playing";

/** What the browsers say when a script cannot be had: Chrome, Firefox and Safari. */
const NO_SCRIPT = /dynamically imported module|importing a module script failed|preload CSS/i;
const isNoScript = (error: unknown): boolean =>
  NO_SCRIPT.test(error instanceof Error ? error.message : String(error));

/** Longer than a slow phone needs to ask for one script. */
const LONGEST_TRY_MS = 30_000;
/** Somebody has just tried again to get a script, on that page. */
let tried: { path: string; at: number } | undefined;

/** "Try again" after a part of the app broke: builds it anew, which asks for its script once more. */
export function tryAgain(error: unknown, again: () => void): void {
  tried = isNoScript(error) ? { path: location.pathname, at: Date.now() } : undefined;
  again();
}

/**
 * A part broke, maybe once more after "Try again". When its script is really gone, a release has taken
 * it away, and only a new page helps: the browser asks first when something typed would be lost. Not
 * without a connection, where the page would be gone too, and never while something plays: the rest of
 * the app goes on without that part, and the listener with their Surah (LSN-12).
 */
export async function partBroke(error: unknown): Promise<void> {
  const isStillGone =
    isNoScript(error) &&
    tried?.path === location.pathname &&
    Date.now() - tried.at < LONGEST_TRY_MS;
  tried = undefined;
  if (!isStillGone || isPlaying()) return;
  const isThere = await fetch("/", { cache: "no-store" }).then(
    (page) => page.ok,
    () => false,
  );
  if (isThere && !isPlaying()) location.reload();
}
