/** What the browsers say when a script cannot be had: Chrome, Firefox and Safari. */
const NO_SCRIPT = /dynamically imported module|importing a module script failed|preload CSS/i;

/**
 * "Try again" after a part of the app broke. A release takes the files of the one before it
 * away, and then only a new page helps; the browser asks first when something typed would be
 * lost. Without a connection it builds the part anew, which asks for its script once more.
 */
export async function tryAgain(error: unknown, again: () => void): Promise<void> {
  if (!NO_SCRIPT.test(error instanceof Error ? error.message : String(error))) {
    again();
    return;
  }
  const isThere = await fetch("/", { cache: "no-store" }).then(
    (page) => page.ok,
    () => false,
  );
  if (isThere) location.reload();
  else again();
}
