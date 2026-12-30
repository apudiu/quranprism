/// <reference types="vite/client" />
// Contrast of the colours as tokens.css has them, by the WCAG formula.
import { describe, expect, it } from "vitest";

import { PALETTES, type Palette } from "./palettes/palettes";
import others from "./palettes/palettes.css?raw";
import css from "./tokens.css?raw";

type Theme = Record<string, string>;

const read = (block: string): Theme =>
  Object.fromEntries(
    [...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map(([, name, hex]) => [name!, hex!]),
  );
const darkAt = css.indexOf("@media (prefers-color-scheme: dark)");
const chosenAt = css.indexOf("@media screen");
const light = read(css.slice(0, darkAt));
const dark = { ...light, ...read(css.slice(darkAt, chosenAt)) };

/** What a palette changes: in the light, when the device is dark, and when a person chose it. */
function changes(palette: Palette): Theme[] {
  if (palette === "green") return [{}, {}, {}];
  const rule = `:root[data-palette="${palette}"]`;
  return ["", ':not([data-theme="light"])', '[data-theme="dark"]'].map((more) => {
    const at = others.indexOf(`${rule}${more} {`);
    if (at < 0) throw new Error(`no rule ${rule}${more}`);
    return read(others.slice(at, others.indexOf("}", at)));
  });
}
const themes = PALETTES.flatMap((palette): [string, Theme][] => {
  const [inLight, inDark] = changes(palette);
  return [
    [`${palette}, light`, { ...light, ...inLight }],
    [`${palette}, dark`, { ...dark, ...inDark }],
  ];
});

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(theme: Theme, front: string, back: string): number {
  const [a, b] = [front, back].map((name) => {
    const hex = theme[name];
    if (!hex) throw new Error(`no colour --${name}`);
    return luminance(hex);
  }) as [number, number];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const TEXT = 4.5;
const CONTROL = 3;
const grounds = ["surface", "page", "sunken", "raised"];
const inFrame = ["frame", "frame-hover"];
const softs = ["brand-soft", "attn-soft", "danger-soft"];

const pairs: [string, string, number][] = [
  ...["ink", "ink-2", "ink-3", "brand", "danger", "attn"].flatMap((text) =>
    grounds.map((ground): [string, string, number] => [text, ground, TEXT]),
  ),
  ...["ink", "ink-2", "ink-3"].flatMap((text) =>
    inFrame.map((ground): [string, string, number] => [text, ground, TEXT]),
  ),
  ...softs.map((soft): [string, string, number] => ["ink", soft, TEXT]),
  ...grounds.map((ground): [string, string, number] => ["edge", ground, CONTROL]),
  // The border of a control in a selected row, and a link and a quiet button on it.
  ["ink-2", "brand-soft", TEXT],
  ["brand", "brand-soft", TEXT],
  ["on-brand", "brand", TEXT],
  ["on-brand", "brand-hover", TEXT],
  ["on-danger", "danger-solid", TEXT],
  ["on-danger", "danger-hover", TEXT],
  // Under the finger.
  ["ink", "press", TEXT],
  ["on-brand", "brand-press", TEXT],
  ["brand", "brand-soft-press", TEXT],
  ["on-danger", "danger-press", TEXT],
  ["attn", "attn-soft", TEXT],
  ["danger", "danger-soft", TEXT],
  // A tooltip.
  ["page", "ink", TEXT],
];

describe.each(themes)("%s", (_, theme) => {
  it.each(pairs)("%s can be read on %s", (front, back, least) => {
    expect(contrast(theme, front, back)).toBeGreaterThanOrEqual(least);
  });
});

it("has every colour in both themes", () => {
  expect(Object.keys(read(css.slice(darkAt, chosenAt))).sort()).toEqual(Object.keys(light).sort());
});

it("lets a choice win over the device, but not on paper", () => {
  const rule = (from: number): string =>
    css.slice(css.indexOf(":root", from), css.indexOf(" {\n    ", from));
  expect(rule(darkAt)).toBe(':root:not([data-theme="light"])');
  expect(css.slice(chosenAt)).toMatch(
    /^@media screen \{\n  :root\[data-theme="dark"\] \{\n    color-scheme: dark;/,
  );
  expect(css).toMatch(/:root\[data-theme="light"\] \{\n  color-scheme: light;/);
  expect(css.match(/data-theme/g)).toHaveLength(3);
});

it("is as dark by choice as by the device", () => {
  const inside = (from: number): string[] =>
    css.slice(from, css.indexOf("}", from)).match(/--.*;/g) ?? [];
  expect(inside(chosenAt).length).toBeGreaterThan(20);
  expect(inside(chosenAt)).toEqual(inside(darkAt));
});

it.each(PALETTES.filter((palette) => palette !== "green"))(
  "%s changes the same colours in the light and in the dark, chosen or not",
  (palette) => {
    const [inLight, inDark, chosen] = changes(palette);
    expect(Object.keys(inLight!).length).toBeGreaterThan(10);
    expect(Object.keys(inDark!)).toEqual(Object.keys(inLight!));
    expect(chosen).toEqual(inDark);
    // Only what the first palette has, and never what means something: yellow and red.
    expect(Object.keys(inLight!).filter((name) => !(name in light))).toEqual([]);
    expect(Object.keys(inLight!).filter((name) => /attn|danger/.test(name))).toEqual([]);
  },
);

it("knows every palette of the style sheet", () => {
  const named = [...others.matchAll(/data-palette="(\w+)"/g)].map(([, name]) => name);
  expect(["green", ...new Set(named)]).toEqual([...PALETTES]);
});
