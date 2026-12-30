/** The font of the verses: the class "verse" shows nothing until the root says how it stands. */

/** Longer than any phone needs for 45 kB. Then it counts as failed, though it may still come. */
const LONGEST_WAIT_MS = 30_000;

const isVerseFont = (face: FontFace): boolean => /^["']?Amiri Quran["']?$/.test(face.family);

let isWatched = false;

/**
 * Sets `data-verse-font` on the root: "ready" when the font is there, "failed" when it will not come.
 * It does not ask for the font: the browser does, when the first verse is on the page.
 *
 * With "failed" the verse is shown all the same, in a font of the device. That may lack a mark, but
 * a listener without any text would lose more, and the recitation goes on meanwhile.
 */
export function watchVerseFont(): void {
  if (isWatched) return;
  isWatched = true;
  const say = (state: "ready" | "failed"): void => {
    document.documentElement.dataset.verseFont = state;
  };
  // Nothing says how the font stands here, so nothing may wait for it.
  if (!("fonts" in document)) return say("failed");
  const face = [...document.fonts].find(isVerseFont);
  if (!face) return say("failed");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = (): void => {
    if (face.status === "loading") timer ??= setTimeout(() => say("failed"), LONGEST_WAIT_MS);
  };
  wait();
  document.fonts.addEventListener("loading", wait);
  const end = (state: "ready" | "failed") => (): void => {
    clearTimeout(timer);
    document.fonts.removeEventListener("loading", wait);
    say(state);
  };
  face.loaded.then(end("ready"), end("failed"));
}
