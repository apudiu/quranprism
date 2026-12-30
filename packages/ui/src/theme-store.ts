// Where a browser keeps the choice of light or dark, and how a page shows it. Without Solid:
// the small script at the top of each page shows it before anything is drawn.

/** Light, dark, or as the device says (D208). */
export type Theme = "system" | "light" | "dark";
export const THEMES: readonly Theme[] = ["system", "light", "dark"];

/** Each app has its own, and in development they share one address and its storage. */
const keyOf = (app: string): string => `qp.${app}.theme`;

export function savedTheme(app: string): Theme {
  try {
    const kept = localStorage.getItem(keyOf(app));
    return THEMES.find((theme) => theme === kept) ?? "system";
  } catch {
    // Blocked. A choice then holds for the page it was made on.
    return "system";
  }
}

export function saveTheme(app: string, theme: Theme): void {
  try {
    if (theme === "system") localStorage.removeItem(keyOf(app));
    else localStorage.setItem(keyOf(app), theme);
  } catch {
    // As above.
  }
}

export function showTheme(theme: Theme): void {
  const root = document.documentElement;
  if (theme === "system") delete root.dataset.theme;
  else root.dataset.theme = theme;
  document
    .querySelector('meta[name="color-scheme"]')
    ?.setAttribute("content", theme === "system" ? "light dark" : theme);
}

export const showSavedTheme = (app: string): void => showTheme(savedTheme(app));
