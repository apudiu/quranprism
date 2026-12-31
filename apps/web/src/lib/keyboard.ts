import { createSignal, onSettled, type Accessor } from "solid-js";

/** Less than any keyboard of a phone, and more than the bar of the browser. */
const KEYBOARD = 150;

/**
 * Whether a phone's keyboard covers the bottom of the page. What is fixed there
 * is then out of sight, or in the way once the page is moved. The browser only
 * says that less of the page is visible; zooming in does the same, and is not a
 * keyboard.
 */
export function useKeyboard(): Accessor<boolean> {
  const [isOpen, setOpen] = createSignal(false);
  onSettled(() => {
    const seen = window.visualViewport;
    if (!seen) return;
    const look = (): void =>
      void setOpen(seen.scale < 1.05 && window.innerHeight - seen.height > KEYBOARD);
    seen.addEventListener("resize", look);
    return () => seen.removeEventListener("resize", look);
  });
  return isOpen;
}
