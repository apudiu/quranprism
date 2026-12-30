import { createSignal, onSettled, type Accessor } from "solid-js";

import { THEMES, saveTheme, savedTheme, showTheme, type Theme } from "./theme-store";

export { THEMES, type Theme };

/**
 * What the next press brings. From "system" first the one that the device does not
 * have, so that something is seen to happen.
 */
export function nextTheme(now: Theme): Theme {
  const device = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  if (now === "system") return device === "dark" ? "light" : "dark";
  return now === device ? "system" : device;
}

/** What the page has: the script at its top put it there. */
const shown = (): Theme =>
  THEMES.find((theme) => theme === document.documentElement.dataset.theme) ?? "system";

/**
 * The theme of one app, chosen apart from the others. It is in the storage of the browser:
 * the pages are files, the same for everybody, and a script in them shows the choice before
 * anything is drawn (showSavedTheme).
 */
export class AppTheme {
  readonly #app: string;

  constructor(app: string) {
    this.#app = app;
  }

  /** The theme of the page, and what changes it. Made once, by UiProvider. */
  start(): [Accessor<Theme>, (theme: Theme) => void] {
    // A page that is taken over was drawn without knowing it, so the choice is told after that.
    const [theme, setTheme] = createSignal<Theme>("system");
    /** What the storage said last. Where it is blocked it never changes, and the choice holds for this page. */
    let saved: Theme = "system";

    onSettled(() => {
      setTheme(shown());
      saved = shown();
      // It may have been chosen in another tab or window, or before Back brought this page again.
      const look = (): void => {
        const now = savedTheme(this.#app);
        if (now === saved) return;
        saved = now;
        showTheme(now);
        setTheme(now);
      };
      look();
      window.addEventListener("storage", look);
      window.addEventListener("pageshow", look);
      return () => {
        window.removeEventListener("storage", look);
        window.removeEventListener("pageshow", look);
      };
    });

    return [
      theme,
      (chosen) => {
        saveTheme(this.#app, chosen);
        saved = savedTheme(this.#app);
        showTheme(chosen);
        setTheme(chosen);
      },
    ];
  }
}
