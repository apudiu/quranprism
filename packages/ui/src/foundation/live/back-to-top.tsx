import type { JSX } from "@solidjs/web";
import { Show, createSignal, onSettled } from "solid-js";

import { ArrowUp } from "../../icons";

export function TopButton(props: {
  /** What it does, for a screen reader and under the mouse. */
  label: string;
}): JSX.Element {
  const [isFar, setFar] = createSignal(false);
  let mark: HTMLSpanElement | undefined;
  let button: HTMLButtonElement | undefined;
  /** To the heading, so that the keyboard goes on from the top as well. */
  const focusTop = (): void => {
    const page = mark?.closest("main");
    (page?.querySelector<HTMLElement>("h1[tabindex]") ?? page)?.focus({ preventScroll: true });
  };
  onSettled(() => {
    // Not there in the tests, which lay nothing out.
    if (!mark || typeof IntersectionObserver === "undefined") return;
    // The mark counts as seen until it is two screens above.
    const watch = new IntersectionObserver(
      (seen) => {
        const isAway = seen.at(-1)?.isIntersecting === false;
        // With the keys to the top: the button goes, and would take the focus with it.
        if (!isAway && button === document.activeElement) focusTop();
        setFar(isAway);
      },
      { rootMargin: "200% 0px 0px 0px" },
    );
    watch.observe(mark);
    return () => watch.disconnect();
  });
  return (
    <>
      <span ref={mark} aria-hidden="true" class="absolute top-0 size-px" />
      <Show when={isFar()}>
        <button
          ref={button}
          type="button"
          title={props.label}
          aria-label={props.label}
          data-back-to-top=""
          class="back-to-top print:hidden fixed z-10 inline-flex size-11 animate-fade-in items-center justify-center rounded-full border border-line bg-raised text-ink-2 shadow-popup transition-colors hover:bg-sunken hover:text-ink pressed:bg-press"
          onClick={() => {
            focusTop();
            const isStill = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            window.scrollTo({ top: 0, behavior: isStill ? "instant" : "smooth" });
          }}
        >
          <ArrowUp />
        </button>
      </Show>
    </>
  );
}
