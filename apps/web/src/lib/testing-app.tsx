// The whole app at an address, and what a person does there: for the tests of
// screens. What answers it comes from fakeBrowser.
import { clearToasts } from "@qp/ui/overlay";
import { render } from "@solidjs/web";
import { expect, vi } from "vitest";

import App from "~/App";
import { showLanguage } from "~/lib/i18n";
import { LAST_RESORT } from "~/lib/i18n/languages";
import { languageOf } from "~/lib/paths";
import { onScreen, until } from "~/lib/testing";

let close: (() => void) | undefined;

/** What went wrong on the page and was caught, so that nobody would hear of it. */
let broken: unknown[] = [];

/** Call in afterEach. Fails when a part of the page broke that should not, also for a moment. */
export function closeApp(meant: string[] = []): void {
  close?.();
  close = undefined;
  document.body.innerHTML = "";
  void clearToasts();
  vi.unstubAllGlobals();
  const errors = broken;
  broken = [];
  vi.mocked(console.error).mockRestore?.();
  expect(errors, "errors on the page").toEqual(meant);
}

/** Opens the app at an address, as somebody who types it. */
export async function openApp(
  path: string,
  screen: "phone" | "desktop" = "desktop",
): Promise<void> {
  close?.();
  document.body.innerHTML = "";
  void clearToasts();
  onScreen(screen);
  if (!vi.isMockFunction(console.error)) {
    vi.spyOn(console, "error").mockImplementation((...said) => void broken.push(said.join(" ")));
  }
  history.replaceState(null, "", path);
  // A page is made in the language of its address, and in a test this file was there before.
  await showLanguage(languageOf(location.pathname) ?? LAST_RESORT);
  close = render(() => <App />, document.body);
}

export const settle = (ms = 30): Promise<void> => new Promise((r) => setTimeout(r, ms));
export const text = (): string => document.body.textContent ?? "";
export const main = (): HTMLElement => document.querySelector("main")!;
export const shows = (what: string): Promise<void> => until(() => expect(text()).toContain(what));
export const at = (address: string): Promise<void> =>
  until(() => expect(location.pathname + location.search).toBe(address));

/** What it says, without what is only looked at: the initials of a person. */
export function textOf(el: Element | null): string {
  const copy = el?.cloneNode(true) as Element | undefined;
  for (const one of copy?.querySelectorAll("[aria-hidden=true]") ?? []) one.remove();
  return copy?.textContent ?? "";
}

/** What a control is called, for who hears it. */
export function nameOf(el: Element): string {
  const by = el.getAttribute("aria-labelledby");
  const named = by
    ?.split(" ")
    .map((one) => textOf(document.getElementById(one)))
    .join(" ");
  return (el.getAttribute("aria-label") ?? named ?? textOf(el)).trim();
}

/**
 * Where something can be pressed: in the box on top, or else on the page and in its
 * menus.
 */
const top = (): ParentNode => dialog() ?? document;
const KINDS = "button, a, [role=menuitem], [role=option], [role=switch]";
const visible = (e: Element): boolean => !e.closest("[inert]") && !e.matches(".invisible");
export const buttons = (within: ParentNode = document): string[] =>
  [...within.querySelectorAll(KINDS)].filter(visible).map(nameOf);
export const find = (name: string, within: ParentNode = top()): HTMLElement | undefined =>
  [...within.querySelectorAll<HTMLElement>(KINDS)].find((b) => visible(b) && nameOf(b) === name);

/** Presses what is called so, once it is there and can be pressed. */
export async function press(name: string): Promise<void> {
  const button = await until(() => {
    const found = find(name);
    expect(found, `"${name}" among ${buttons(top()).join(" | ")}`).toBeDefined();
    expect((found as HTMLButtonElement).disabled, `"${name}" is disabled`).not.toBe(true);
    return found!;
  });
  button.focus();
  button.click();
  await settle();
}

/** Opens a menu by its button, and gives its entries. */
export async function menu(name: string): Promise<string[]> {
  await press(name);
  return until(() => {
    const items = [...document.querySelectorAll("[role=menuitem]")].map(nameOf);
    const button = find(name);
    const state = `expanded ${button?.getAttribute("aria-expanded")}, busy ${button?.getAttribute("aria-busy")}`;
    const focus = document.activeElement ? nameOf(document.activeElement).slice(0, 60) : "nothing";
    expect(items.length, `"${name}": ${state}, the focus is on "${focus}"`).toBeGreaterThan(0);
    return items;
  });
}

export const dialog = (): HTMLElement | null =>
  [...document.querySelectorAll<HTMLElement>("[role=dialog], [role=alertdialog]")].at(-1) ?? null;
/** Until it has the focus: that comes last, and takes it from where a test is quicker. */
export const dialogShows = (title: string): Promise<void> =>
  until(() => {
    expect(dialog()?.textContent).toContain(title);
    expect(dialog()!.contains(document.activeElement)).toBe(true);
  });
/** Until the focus is back on the page: that closes a menu which a test opened before it. */
export const noDialog = (): Promise<void> =>
  until(() => {
    expect(dialog()).toBeNull();
    expect(document.activeElement, "the focus is lost").not.toBe(document.body);
  });

/** The control of a field, by its label: in the box on top, or else on the page. */
export const field = (label: string): Promise<HTMLInputElement> =>
  until(() => {
    const labels = [...top().querySelectorAll("label")];
    const named = labels.find((one) => one.textContent?.trim() === label);
    expect(named, `"${label}" among ${labels.map((l) => l.textContent).join(" | ")}`).toBeDefined();
    return (named!.control ?? named!.querySelector("input")) as HTMLInputElement;
  });

/** Types into a field, as a person or a password manager does. */
export async function fill(label: string, value: string): Promise<HTMLInputElement> {
  const input = await field(label);
  input.focus();
  input.value = value;
  input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await settle();
  return input;
}

/** What is said to be wrong with a field, as a screen reader finds it. */
export const saidUnder = (label: string, words: string): Promise<void> =>
  until(async () => {
    const control = await field(label);
    const said = (control.getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ");
    expect(said).toContain(words);
    expect(control.getAttribute("aria-invalid")).toBe("true");
  });

/** The heading of the page. */
export const title = (what: string): Promise<void> =>
  until(() => expect(document.querySelector("main h1")?.textContent).toBe(what));
