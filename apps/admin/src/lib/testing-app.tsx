// The whole app at an address, and what a person does there: for the tests of
// screens. What answers it comes from fakeBrowser, or from lib/testing-people.
import { clearToasts } from "@qp/ui/overlay";
import { render } from "@solidjs/web";
import { focusManager } from "@tanstack/solid-query";
import { expect, vi } from "vitest";

import App from "~/App";
import { onScreen, until } from "~/lib/testing";

let close: (() => void) | undefined;

/** What went wrong on the page and was caught, so that nobody would hear of it. */
let broken: unknown[] = [];

/** Call in afterEach. Fails when a part of the page broke, also for a moment. */
export function closeApp(): void {
  close?.();
  close = undefined;
  document.body.innerHTML = "";
  void clearToasts();
  vi.unstubAllGlobals();
  const errors = broken;
  broken = [];
  vi.mocked(console.error).mockRestore?.();
  expect(errors, "errors on the page").toEqual([]);
}

/** Opens the app at an address, as somebody who types it. */
export function openApp(path: string, screen: "phone" | "desktop" = "desktop"): void {
  close?.();
  document.body.innerHTML = "";
  void clearToasts();
  onScreen(screen);
  if (!vi.isMockFunction(console.error)) {
    vi.spyOn(console, "error").mockImplementation((...said) => void broken.push(said.join(" ")));
  }
  history.replaceState(null, "", path);
  close = render(() => <App />, document.body);
}

export const settle = (ms = 30): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** Hours add up: what was read when they came back the last time is old again too. */
let away = 0;
/** Somebody was in another window for an hour, and comes back to this one. */
export async function comeBack(): Promise<void> {
  const now = Date.now() + (away += 3_600_000);
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
  focusManager.setFocused(false);
  focusManager.setFocused(true);
  await settle(100);
  focusManager.setFocused(undefined);
  clock.mockRestore();
}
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
 * menus. The frame has buttons of the same names.
 */
const top = (): ParentNode => dialog() ?? document;
const FRAME = "aside, header, nav";

const KINDS = "button, a, [role=menuitem], [role=option], [role=switch]";
const visible = (e: Element): boolean =>
  !e.closest("[inert]") &&
  !e.matches(".invisible") &&
  (e.closest("main") !== null || !e.closest(FRAME));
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

/** Of a list in our look the <select> behind it, which is what the form reads. */
const selectOf = (control: HTMLElement | null | undefined): HTMLElement | null | undefined => {
  for (let at = control?.parentElement, up = 0; at && up < 4; at = at.parentElement, up++) {
    const select = at.querySelector<HTMLSelectElement>(":scope > select");
    if (select) return select;
    if (at.matches("[data-field]")) break;
  }
  return control;
};

/** The control with this label. */
export async function field(label: string): Promise<HTMLInputElement> {
  return until(() => {
    const labels = [...top().querySelectorAll("label")];
    const own = labels.find((l) => l.textContent?.trim() === label);
    const control = selectOf(own?.control);
    expect(control, `${label} among ${labels.map((l) => l.textContent).join(" | ")}`).toBeTruthy();
    return control as HTMLInputElement;
  });
}

export async function fill(label: string, value: string): Promise<HTMLInputElement> {
  const input = await field(label);
  input.focus();
  input.value = value;
  input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await settle();
  return input;
}

/** What can be chosen: not what still answers the text before. */
export const OFFERED = "[role=listbox]:not([aria-busy=true]) [role=option]";

/** Looks for something in a picker, and gives what it offers. */
export async function look(label: string, typed: string): Promise<string[]> {
  await fill(label, typed);
  return until(() => {
    const found = [...document.querySelectorAll(OFFERED)].map(nameOf);
    expect(found.length).toBeGreaterThan(0);
    return found;
  });
}

/** Chooses in a picker what begins so. */
export async function pick(label: string, typed: string, name = typed): Promise<void> {
  await fill(label, typed);
  const option = await until(() => {
    const found = [...document.querySelectorAll<HTMLElement>(OFFERED)];
    const one = found.find((o) => nameOf(o).startsWith(name));
    expect(one, `${name} among ${found.map(nameOf).join(" | ")}`).toBeDefined();
    return one!;
  });
  option.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
  option.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  option.click();
  await settle();
}

/** What stands under a control: what is wrong with it, or its hint. */
export async function said(label: string): Promise<string> {
  const control = await field(label);
  return (control.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((one) => document.getElementById(one)?.textContent ?? "")
    .join(" ")
    .trim();
}
export const saidUnder = (label: string, words: string): Promise<void> =>
  until(async () => expect(await said(label)).toContain(words));

/** The rows of the table on the page. */
export const rows = (): string[] =>
  [...main().querySelectorAll("tbody tr, [role=row]")]
    .map((r) => r.textContent ?? "")
    .filter(Boolean);
