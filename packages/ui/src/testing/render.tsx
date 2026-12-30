import { render, type JSX } from "@solidjs/web";
import { expect, onTestFinished, vi } from "vitest";

import { InputProvider } from "../form/inputs/settings";
import { UiProvider, type UiSettings } from "../provider";
import { AppTheme } from "../theme";
import { inputWords } from "./input-words";
import { words } from "./words";

export const appTheme = new AppTheme("test");

export interface Shown {
  root: HTMLElement;
  /** The first match, in the page or in a popup beside it. */
  $: <T extends Element = HTMLElement>(selector: string) => T;
  /** The control, link or button with this name. */
  named: <T extends HTMLElement = HTMLElement>(selector: string, name: string) => T;
}

function find<T extends Element>(selector: string): T {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`nothing matches ${selector} in ${document.body.innerHTML}`);
  return el;
}

/** Shows something in an app that has words for the shared parts, until the test ends. */
export function show(Content: () => JSX.Element, settings: Partial<UiSettings> = {}): Shown {
  const root = document.body.appendChild(document.createElement("div"));
  const dispose = render(
    () => (
      <UiProvider
        text={words}
        appTheme={appTheme}
        errorText={(error) => String(error)}
        {...settings}
      >
        <InputProvider text={inputWords}>
          <Content />
        </InputProvider>
      </UiProvider>
    ),
    root,
  );
  onTestFinished(() => {
    dispose();
    document.body.replaceChildren();
  });
  return {
    root,
    $: find,
    named<T extends HTMLElement>(selector: string, name: string) {
      const all = [...document.querySelectorAll<T>(selector)];
      const el = all.find((e) => (e.getAttribute("aria-label") ?? e.textContent)?.trim() === name);
      if (!el) throw new Error(`no ${selector} called ${name}`);
      return el;
    },
  };
}

/**
 * Not the second it waits by itself: the first popup of a run imports its part,
 * which takes longer than that on a busy machine that has nothing cached.
 */
export const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 10_000 });

export const press = (el: Element, key: string): boolean =>
  el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));

export function type(input: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  input.value = text;
  input.dispatchEvent(new InputEvent("input", { bubbles: true }));
}

/** What a screen reader says about it after its name. */
export const describedBy = (el: Element): string[] =>
  (el.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .filter(Boolean);

export { expect };
