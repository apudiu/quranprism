// The palettes to choose from. One of them stays, and this folder goes: palettes.css.

export const PALETTES = ["green", "indigo", "plum"] as const;
export type Palette = (typeof PALETTES)[number];

/** Shows the page in one of them. Not kept: it is for looking at them, not for listeners. */
export function showPalette(palette: Palette): void {
  const root = document.documentElement;
  if (palette === "green") delete root.dataset.palette;
  else root.dataset.palette = palette;
}
